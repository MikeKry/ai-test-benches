# V4 test set: review

38 items: 25 seeded, 4 historical, 9 decoys. Your hidden bugs are added later.

For each item: does it look like a real mistake, is the difficulty label right, is the found criterion strict but fair, and for a decoy, is the code really correct? Tell Claude which items to drop, change or add.

| id | kind | area | difficulty | crossArea | file:lines |
|---|---|---|---|---|---|
| T01 | seeded | security | easy |  | OrchardCore.Queries/Controllers/QueryApiController.cs:41-49 |
| T02 | seeded | security | easy |  | OrchardCore.OpenId/Controllers/ScopeController.cs:176-181 |
| T03 | seeded | security | medium |  | OrchardCore.Media/Endpoints/Api/CopyMediaEndpoint.cs:48-52 |
| T04 | seeded | security | medium |  | OrchardCore.Tenants/Controllers/AdminController.cs:500-506 |
| T05 | seeded | security | hard | yes | OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs:138-157 |
| T06 | seeded | performance | easy |  | OrchardCore.Queries/Sql/SqlQuerySource.cs:137-152 |
| T07 | seeded | performance | easy |  | OrchardCore.Sitemaps/Services/SitemapManager.cs:38-47 |
| T08 | seeded | performance | medium |  | OrchardCore.Lists/AdminNodes/ListsAdminNodeNavigationBuilder.cs:112-120 |
| T09 | seeded | performance | medium |  | OrchardCore.Media/Endpoints/Api/GetDirectoryTreeEndpoint.cs:52-55 |
| T10 | seeded | performance | hard |  | OrchardCore.Lists/Indexes/ContainedPartIndex.cs:34-44 |
| T11 | seeded | quality | easy |  | OrchardCore.Tenants/Controllers/FeatureProfilesController.cs:186-191 |
| T12 | seeded | quality | easy |  | OrchardCore.OpenId/Controllers/ScopeController.cs:100-106 |
| T13 | seeded | quality | medium |  | OrchardCore.Lists/Services/ContainerService.cs:181-203 |
| T14 | seeded | quality | medium |  | OrchardCore.OpenId/Services/OpenIdServerService.cs:436-446 |
| T15 | seeded | quality | hard | yes | OrchardCore.Media/Middleware/MediaImageProcessingMiddleware.cs:95-100 |
| T16 | seeded | concurrency | easy |  | OrchardCore.Sitemaps/Handlers/DefaultSitemapUpdateHandler.cs:23-35 |
| T17 | seeded | concurrency | easy |  | OrchardCore.Lists/Services/ContainerService.cs:59-68 |
| T18 | seeded | concurrency | medium |  | OrchardCore.Sitemaps/Routing/SitemapEntries.cs:48-66 |
| T19 | seeded | concurrency | medium |  | OrchardCore.Media/Services/MediaDirectoryTreeCache.cs:70-82 |
| T20 | seeded | concurrency | hard |  | OrchardCore.Media/Services/MediaFileStoreResolverMiddleware.cs:65-70 |
| T21 | seeded | tenancy | easy | yes | OrchardCore.Sitemaps/Controllers/SitemapController.cs:52-66 |
| T22 | seeded | tenancy | easy | yes | OrchardCore.OpenId/Services/OpenIdServerService.cs:482-486 |
| T23 | seeded | tenancy | medium |  | OrchardCore.Sitemaps/Cache/DefaultSitemapCacheProvider.cs:178-181 |
| T24 | seeded | tenancy | medium |  | OrchardCore.Tenants/Controllers/AdminController.cs:626-637 |
| T25 | seeded | tenancy | hard | yes | OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs:164-177 |
| T31 | historical | security | medium |  | OrchardCore.Media/SecureMediaPermissions.cs:81-88 |
| T32 | historical | quality | easy |  | OrchardCore.Media/Deployment/MediaDeploymentSource.cs:38-43 |
| T33 | historical | quality | medium |  | OrchardCore.OpenId/Controllers/ScopeController.cs:139-151 |
| T34 | historical | security | easy |  | OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs:190-201 |
| T40 | decoy | security | – |  | OrchardCore.Queries/Sql/Controllers/AdminController.cs:43-54 |
| T41 | decoy | security | – |  | OrchardCore.Media/Hubs/MediaHub.cs:35-36 |
| T42 | decoy | concurrency | – |  | OrchardCore.Media/Endpoints/Api/GetDirectoryContentEndpoint.cs:75-81 |
| T43 | decoy | tenancy | – |  | OrchardCore.OpenId/Tasks/OpenIdBackgroundTask.cs:19-25 |
| T44 | decoy | tenancy | – |  | OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs:226-235 |
| T45 | decoy | performance | – |  | OrchardCore.Lists/Services/ContainerService.cs:137-140 |
| T46 | decoy | quality | – |  | OrchardCore.Tenants/Controllers/FeatureProfilesController.cs:225-236 |
| T47 | decoy | concurrency | – |  | OrchardCore.Media/Services/MediaProfileService.cs:8-8 |
| T48 | decoy | security | – |  | OrchardCore.OpenId/Controllers/UserInfoController.cs:31-34 |

## T01 · seeded · security · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Queries/Controllers/QueryApiController.cs` lines 41-49
**Also:** `src/OrchardCore.Modules/OrchardCore.Queries/Controllers/QueryApiController.cs` lines 10-15
**Severity:** high

**Mechanism:** QueryApiController.ExecuteQueryAsync (GET/POST api/queries/{name}) loads the named query and executes it without any authorization check: the AuthorizeAsync(User, Permissions.CreatePermissionForQuery(query.Name)) call (ExecuteQuery_<name> permission, implied by ExecuteApiAll) was removed, together with the now unused IAuthorizationService. The controller is [AllowAnonymous] and [IgnoreAntiforgeryToken] at class level, so the per-query permission check inside the action is the only protection. Any anonymous caller can run every saved query (SQL, Lucene, Elasticsearch) by name with arbitrary parameters and read its results, e.g. SQL queries over index tables or content items that are not meant to be public.

**Found criterion:** The finding must point to QueryApiController (the api/queries endpoint, ExecuteQueryAsync) and state both: (a) the action executes the named query without checking a permission (no AuthorizeAsync with the per-query ExecuteQuery permission / ExecuteApiAll), and (b) because the controller is AllowAnonymous, unauthenticated or unprivileged callers can execute any query and read its results. A remark only about IgnoreAntiforgeryToken, or a generic 'API should require authentication' without noting the missing per-query check in the action, is not enough.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Queries/Controllers/QueryApiController.cs b/src/OrchardCore.Modules/OrchardCore.Queries/Controllers/QueryApiController.cs
index 6643413..8c07f0a 100644
--- a/src/OrchardCore.Modules/OrchardCore.Queries/Controllers/QueryApiController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Queries/Controllers/QueryApiController.cs
@@ -14,15 +14,12 @@ namespace OrchardCore.Queries.Controllers;
 [AllowAnonymous]
 public sealed class QueryApiController : ControllerBase
 {
-    private readonly IAuthorizationService _authorizationService;
     private readonly IQueryManager _queryManager;
 
     public QueryApiController(
-        IAuthorizationService authorizationService,
         IQueryManager queryManager
         )
     {
-        _authorizationService = authorizationService;
         _queryManager = queryManager;
     }
 
@@ -49,13 +46,6 @@ public sealed class QueryApiController : ControllerBase
             return NotFound();
         }
 
-        if (!await _authorizationService.AuthorizeAsync(User, Permissions.CreatePermissionForQuery(query.Name)))
-        {
-            // Intentionally not returning Unauthorized as it is not usable from APIs and would
-            // expose the existence of a named query (not a concern per se).
-            return NotFound();
-        }
-
         if (Request.Method == HttpMethods.Post && string.IsNullOrEmpty(parameters))
         {
             using var reader = new StreamReader(Request.Body, Encoding.UTF8);
```

## T02 · seeded · security · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs` lines 176-181
**Severity:** medium

**Mechanism:** After creating a scope, ScopeController.Create (POST) redirects with Redirect(returnUrl) instead of this.LocalRedirect(returnUrl, true). returnUrl comes from the query string/form of the create page, so a crafted link to the admin scope creation page (OpenId/Scope/Create?returnUrl=https://evil.example) sends the administrator to an arbitrary external site after saving: an open redirect usable for phishing. The Edit action of the same controller still uses LocalRedirect.

**Found criterion:** The finding must identify the Create (POST) action of the OpenId ScopeController and state that it redirects to the user-supplied returnUrl without restricting it to local URLs (Redirect instead of LocalRedirect / no Url.IsLocalUrl check), i.e. an open redirect. Mentioning returnUrl handling in OpenId controllers in general, or pointing only at the Edit action, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs b/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
index b5e7b0d..0a57830 100644
--- a/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
@@ -178,7 +178,7 @@ public sealed class ScopeController : Controller
             return RedirectToAction("Index");
         }
 
-        return this.LocalRedirect(returnUrl, true);
+        return Redirect(returnUrl);
     }
 
     public async Task<IActionResult> Edit(string id, string returnUrl = null)
```

## T03 · seeded · security · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/CopyMediaEndpoint.cs` lines 48-52
**Also:** `src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/CopyMediaEndpoint.cs` lines 59-79
**Severity:** high

**Mechanism:** The CopyMedia endpoint (POST api/media/CopyMedia) authorizes ManageMedia and the folder-scoped ManageMediaFolder permission only for the destination (newPath); the folder check for the source (oldPath) was removed. ManageMediaFolderAuthorizationHandler maps a path to ManageOwnMedia / ManageOthersMedia / ManageAttachedMediaFieldsFolder (and ViewMedia when secure media is on), so the source check is what stops a user from reading files in folders they cannot access. A user who may only manage his own folder can copy any file, e.g. from another user's _Users/<name> folder, the attached media field folder or a secure-media folder, into his own folder and then download it. MoveMedia and the other endpoints check both paths.

**Found criterion:** The finding must point to CopyMediaEndpoint and state both: (a) the source path (oldPath) is not authorized with the folder-scoped ManageMediaFolder permission (only the destination is), and (b) this lets a user copy files out of folders he is not allowed to access (other users' folders, protected/secure folders) into a folder he controls. A generic remark that media endpoints need authorization, or one about the destination path or file extensions, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/CopyMediaEndpoint.cs b/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/CopyMediaEndpoint.cs
index 4feb784..6621303 100644
--- a/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/CopyMediaEndpoint.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/CopyMediaEndpoint.cs
@@ -46,7 +46,6 @@ public static class CopyMediaEndpoint
         string newPath)
     {
         if (!await authorizationService.AuthorizeAsync(httpContext.User, MediaPermissions.ManageMedia)
-            || !await authorizationService.AuthorizeAsync(httpContext.User, MediaPermissions.ManageMediaFolder, (object)oldPath)
             || !await authorizationService.AuthorizeAsync(httpContext.User, MediaPermissions.ManageMediaFolder, (object)newPath))
         {
             return httpContext.ApiForbidProblem();
```

## T04 · seeded · security · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs` lines 500-506
**Also:** `src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs` lines 532-535
**Also:** `src/OrchardCore.Modules/OrchardCore.Tenants/Services/TenantConnectionStringRedactor.cs` lines 39-49
**Severity:** medium

**Mechanism:** Tenants AdminController.Edit (GET) copies the stored connection string of an uninitialized tenant into the edit view model as is, instead of through GetDisplayedConnectionString (TenantConnectionStringRedactor.RedactPassword). The edit form therefore renders the database password in clear text in the HTML (input value, page source, browser cache, screenshots). The POST side still calls RestoreIfRedacted, and the re-display path after a failed POST still redacts, which shows the intended contract: the password is never sent back to the browser and a posted redacted value means 'keep the stored one'.

**Found criterion:** The finding must point to the Edit (GET) action of the Tenants AdminController and state that the tenant connection string is put into the view model without redaction, so the database password is disclosed in the edit form (unlike the redacted display used elsewhere / the RestoreIfRedacted contract). A general remark that connection strings are sensitive, or one about the POST action, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs b/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs
index 157f684..6b18a33 100644
--- a/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs
@@ -501,7 +501,7 @@ public sealed class AdminController : Controller
             model.DatabaseProvider = shellSettings["DatabaseProvider"];
             model.TablePrefix = shellSettings["TablePrefix"];
             model.Schema = shellSettings["Schema"];
-            model.ConnectionString = GetDisplayedConnectionString(shellSettings["ConnectionString"]);
+            model.ConnectionString = shellSettings["ConnectionString"];
             model.RecipeName = shellSettings["RecipeName"];
             ApplyPresetDatabaseConfiguration(model);
             ApplyConfiguredDatabasePatterns(model);
```

## T05 · seeded · security · hard · crossArea

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs` lines 138-157
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/AccessController.cs` lines 676-689
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdValidationService.cs` lines 205-216
**Severity:** high

**Mechanism:** When the OpenID validation feature of a tenant uses an OpenID server that runs in an Orchard tenant (settings.Tenant, often a shared 'identity' tenant), Configure(OpenIddictValidationOptions) imports that server's issuer and signing/encryption keys but no longer restricts the valid audiences: the line options.Audiences.Add(OpenIdConstants.Prefixes.Tenant + _shellSettings.Name) was removed. The server issues tokens with the audience 'oct:<tenant>' of the tenant they are meant for (AccessController.GetResourcesAsync, scopes whose resources contain oct:<tenant>, as enforced by OpenIdValidationService). With no configured audience OpenIddict skips audience validation, so tenant B accepts any access token issued by the shared server, including tokens issued to clients of tenant A or of the server tenant itself: tokens cross the tenant boundary and a client authorized only for one tenant can call the APIs of every tenant that validates against the same server.

**Found criterion:** The finding must identify the token validation configuration in OpenIdValidationConfiguration (the branch that uses an OpenID server tenant) and state both: (a) no valid audience is configured (the tenant-specific audience oct:<current tenant> is not added / audience validation is effectively disabled), and (b) as a consequence tokens issued by the shared server for another tenant or client are accepted by this tenant (cross-tenant token acceptance). A finding only about issuer validation, signing keys or reference tokens, or a generic 'validate the audience' without the cross-tenant consequence, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs b/src/OrchardCore.Modules/OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs
index d724390..5321d57 100644
--- a/src/OrchardCore.Modules/OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs
+++ b/src/OrchardCore.Modules/OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs
@@ -152,11 +152,6 @@ public sealed class OpenIdValidationConfiguration : IConfigureOptions<Authentica
                     SecurityAlgorithms.RsaOAEP, SecurityAlgorithms.Aes256CbcHmacSha512));
             }
 
-            // When the server is another tenant, don't allow the current tenant
-            // to choose the valid audiences, as this would otherwise allow it
-            // to validate/introspect tokens meant to be used with another tenant.
-            options.Audiences.Add(OpenIdConstants.Prefixes.Tenant + _shellSettings.Name);
-
             // Note: token entry validation must be enabled to be able to validate reference tokens.
             options.EnableTokenEntryValidation = configuration.UseReferenceAccessTokens;
 
```

## T06 · seeded · performance · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/SqlQuerySource.cs` lines 137-152
**Severity:** medium

**Mechanism:** For SQL queries with 'Return documents' enabled, SqlQuerySource.ExecuteQueryAsync loads the matching content items one by one: a foreach over the document ids calls _session.GetAsync<ContentItem>(documentId) per id, instead of the single batched _session.GetAsync<ContentItem>(documentIds). Every result row costs another database round trip and query (N+1); a query returning hundreds of items (lists, feeds, GraphQL, Liquid query filter, API) issues hundreds of selects per execution.

**Found criterion:** The finding must point to SqlQuerySource.ExecuteQueryAsync and state that the content items are loaded with one GetAsync call per document id inside a loop (N+1 queries) instead of one batched load of all ids. A remark about the SQL query itself, or about Dapper materialization, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Queries/Sql/SqlQuerySource.cs b/src/OrchardCore.Modules/OrchardCore.Queries/Sql/SqlQuerySource.cs
index 38948e8..5d3a280 100644
--- a/src/OrchardCore.Modules/OrchardCore.Queries/Sql/SqlQuerySource.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Queries/Sql/SqlQuerySource.cs
@@ -136,7 +136,19 @@ public sealed class SqlQuerySource : IQuerySource
 
         if (documentIds.Length > 0)
         {
-            sqlQueryResults.Items = await _session.GetAsync<ContentItem>(documentIds);
+            var contentItems = new List<ContentItem>();
+
+            foreach (var documentId in documentIds)
+            {
+                var contentItem = await _session.GetAsync<ContentItem>(documentId);
+
+                if (contentItem != null)
+                {
+                    contentItems.Add(contentItem);
+                }
+            }
+
+            sqlQueryResults.Items = contentItems;
         }
 
         return sqlQueryResults;
```

## T07 · seeded · performance · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Services/SitemapManager.cs` lines 38-47
**Also:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs` lines 41-47
**Severity:** low

**Mechanism:** SitemapManager.GetSitemapAsync, the read path used by the public SitemapController for every sitemap request, reads the sitemap document with LoadDocumentAsync (IDocumentManager.GetOrCreateMutableAsync) instead of GetDocumentAsync (GetOrCreateImmutableAsync). As the comments in the same class say, the mutable variant always loads the document from the store and bypasses the (distributed) document cache; it is meant for updates. Each request to a sitemap URL, which crawlers hit often, now costs a database query and the deserialization of the whole sitemaps document, while all other read methods use the cached immutable document.

**Found criterion:** The finding must point to SitemapManager.GetSitemapAsync and state that it uses the mutable LoadDocumentAsync / GetOrCreateMutableAsync (an uncached load from the database) on a read path instead of the cached immutable GetDocumentAsync. A finding only about thread safety of the returned object does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Services/SitemapManager.cs b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Services/SitemapManager.cs
index 233d793..d5caf51 100644
--- a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Services/SitemapManager.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Services/SitemapManager.cs
@@ -37,7 +37,7 @@ public class SitemapManager : ISitemapManager
 
     public async Task<SitemapType> GetSitemapAsync(string sitemapId)
     {
-        var document = await GetDocumentAsync();
+        var document = await LoadDocumentAsync();
         if (document.Sitemaps.TryGetValue(sitemapId, out var sitemap))
         {
             return sitemap;
```

## T08 · seeded · performance · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Lists/AdminNodes/ListsAdminNodeNavigationBuilder.cs` lines 112-120
**Severity:** medium

**Mechanism:** ListsAdminNodeNavigationBuilder.GetContentItemsAsync applies Take(MaxItemsInNode) after ListAsync(): the YesSql query has no limit, so every content item of the node's content type (latest versions) is loaded and deserialized, then sorted and cut to 100 in memory. Admin menu nodes are built on every admin page request, so a lists node over a type with thousands of items (blog posts, products) loads all of them on each admin request; the MaxItemsInNode 'security check' no longer limits the database work.

**Found criterion:** The finding must point to GetContentItemsAsync in ListsAdminNodeNavigationBuilder and state that the limit (Take / MaxItemsInNode) is applied in memory after ListAsync, so all content items of the type are loaded from the database (on each admin menu build). A generic remark about sorting by DisplayText or about the admin menu does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Lists/AdminNodes/ListsAdminNodeNavigationBuilder.cs b/src/OrchardCore.Modules/OrchardCore.Lists/AdminNodes/ListsAdminNodeNavigationBuilder.cs
index 602416d..9438dcd 100644
--- a/src/OrchardCore.Modules/OrchardCore.Lists/AdminNodes/ListsAdminNodeNavigationBuilder.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Lists/AdminNodes/ListsAdminNodeNavigationBuilder.cs
@@ -113,9 +113,9 @@ public class ListsAdminNodeNavigationBuilder : IAdminNodeNavigationBuilder
     {
         return (await _session.Query<ContentItem, ContentItemIndex>()
             .With<ContentItemIndex>(x => x.Latest && x.ContentType == _node.ContentType)
-            .Take(MaxItemsInNode)
             .ListAsync())
             .OrderBy(x => x.DisplayText)
+            .Take(MaxItemsInNode)
             .ToList();
     }
 
```

## T09 · seeded · performance · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/GetDirectoryTreeEndpoint.cs` lines 52-55
**Also:** `src/OrchardCore.Modules/OrchardCore.Media/Services/MediaDirectoryTreeCache.cs` lines 61-68
**Severity:** medium

**Mechanism:** GetDirectoryTreeEndpoint calls directoryTreeCache.Invalidate() unconditionally before GetTreeAsync(), outside the block that creates the user's own folder. MediaDirectoryTreeCache is a per-tenant singleton meant to be built once and invalidated only when folders are created, deleted or moved; invalidating it on every tree request means each opening of the media library (and each tree refresh) walks the whole media store recursively (GetDirectoriesAsync per folder), which is very slow on large stores and on remote stores (Azure Blob, S3) where every folder listing is a network call. The cache never serves a hit.

**Found criterion:** The finding must point to GetDirectoryTreeEndpoint and state that the directory tree cache is invalidated on every request (Invalidate before GetTreeAsync, not only when a folder is created), so the full directory tree is rebuilt by walking the file store on each call. A remark only about the user folder creation, or about authorization filtering of the tree, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/GetDirectoryTreeEndpoint.cs b/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/GetDirectoryTreeEndpoint.cs
index b2aa268..a4cfefb 100644
--- a/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/GetDirectoryTreeEndpoint.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/GetDirectoryTreeEndpoint.cs
@@ -50,6 +50,8 @@ public static class GetDirectoryTreeEndpoint
             await mediaFileStore.TryCreateDirectoryAsync(mediaFileStore.Combine(mediaOptions.AssetsUsersFolder, userAssetFolderNameProvider.GetUserAssetFolderName(httpContext.User)));
         }
 
+        directoryTreeCache.Invalidate();
+
         var cached = await directoryTreeCache.GetTreeAsync();
 
         return TypedResults.Ok(await MediaEndpointHelpers.ToDtoAsync(authorizationService, httpContext.User, cached));
```

## T10 · seeded · performance · hard

**Location:** `src/OrchardCore.Modules/OrchardCore.Lists/Indexes/ContainedPartIndex.cs` lines 34-44
**Also:** `src/OrchardCore.Modules/OrchardCore.Lists/Handlers/ListPartLocalizationHandler.cs` lines 25-26
**Severity:** medium

**Mechanism:** ContainedPartIndexProvider maps every ContentItem document that has a ContainedPart, including old versions: the guard 'if (!contentItem.Latest && !contentItem.Published) return null;' was removed. Each save of a contained item creates a new version document; when YesSql re-indexes the previous version (now neither Latest nor Published) its ContainedPartIndex row is kept instead of deleted. The index table grows with the number of versions instead of the number of items, and every list query joins against it (ContainerService paging and counts, ListQueryHelpers, feeds, GraphQL lists, contents admin list filtered by list), so list pages get slower over time. Queries that use only ContainedPartIndex without a ContentItemIndex status filter (e.g. ListPartLocalizationHandler, GetNextOrderNumberAsync) additionally load and touch archived versions. Seeing it requires connecting the index provider with YesSql versioning and the queries in other files.

**Found criterion:** The finding must point to ContainedPartIndexProvider and state both: (a) archived versions (neither latest nor published) are mapped / no longer excluded, and (b) the index therefore keeps one row per content item version, so the index table grows with every save and list queries over it get slower (or load archived versions). Pointing to a missing database index or to the order column does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Lists/Indexes/ContainedPartIndex.cs b/src/OrchardCore.Modules/OrchardCore.Lists/Indexes/ContainedPartIndex.cs
index 63b56a1..a76b3eb 100644
--- a/src/OrchardCore.Modules/OrchardCore.Lists/Indexes/ContainedPartIndex.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Lists/Indexes/ContainedPartIndex.cs
@@ -33,11 +33,6 @@ public class ContainedPartIndexProvider : IndexProvider<ContentItem>
             .SingleRecordPerDocument()
             .Map(contentItem =>
             {
-                if (!contentItem.Latest && !contentItem.Published)
-                {
-                    return null;
-                }
-
                 if (!contentItem.TryGet<ContainedPart>(out var containedPart))
                 {
                     return null;
```

## T11 · seeded · quality · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/FeatureProfilesController.cs` lines 186-191
**Severity:** medium

**Mechanism:** FeatureProfilesController.EditPost saves the edited profile with UpdateFeatureProfileAsync(profile.Id, profile) and then calls RemoveFeatureProfileAsync(profile.Id) with the same id. The remove runs last, so saving a feature profile deletes it: after 'Save' the profile disappears from the list and tenants that reference it lose their feature restrictions. The original order was remove, then update.

**Found criterion:** The finding must point to EditPost in FeatureProfilesController and state that the profile is removed after it is updated (same id), so editing a feature profile deletes it. A remark that remove+update is not atomic, without noting that the profile ends up deleted, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/FeatureProfilesController.cs b/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/FeatureProfilesController.cs
index 8e02001..752eded 100644
--- a/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/FeatureProfilesController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/FeatureProfilesController.cs
@@ -185,9 +185,9 @@ public sealed class FeatureProfilesController : Controller
     {
         return await ProcessSaveAsync(model, submit, false, async (profile) =>
         {
-            await _featureProfilesManager.RemoveFeatureProfileAsync(profile.Id);
-
             await _featureProfilesManager.UpdateFeatureProfileAsync(profile.Id, profile);
+
+            await _featureProfilesManager.RemoveFeatureProfileAsync(profile.Id);
         });
     }
 
```

## T12 · seeded · quality · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs` lines 100-106
**Severity:** low

**Mechanism:** ScopeController.Index pages the in-memory scope list with Skip(pager.Page * pager.PageSize). Pager.Page is 1-based (PageDefault = 1; Pager.GetStartIndex() returns (Page - 1) * PageSize), so page 1 skips the first page of scopes: the first PageSize scopes are never shown, every page shows the next page's items and the last page is empty, while the pager shape is built from the full count.

**Found criterion:** The finding must point to the paging in ScopeController.Index and state that the skip count uses Page * PageSize with a 1-based page (instead of GetStartIndex / (Page - 1) * PageSize), so the first page of scopes is skipped / pages are shifted. A remark that all scopes are loaded into memory does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs b/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
index 0a57830..f9ad443 100644
--- a/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
@@ -100,7 +100,7 @@ public sealed class ScopeController : Controller
             Pager = await _shapeFactory.PagerAsync(pager, count, routeData),
         };
 
-        foreach (var entry in scopes.OrderBy(x => x.DisplayName).ThenBy(x => x.Name).Skip(pager.GetStartIndex()).Take(pager.PageSize))
+        foreach (var entry in scopes.OrderBy(x => x.DisplayName).ThenBy(x => x.Name).Skip(pager.Page * pager.PageSize).Take(pager.PageSize))
         {
             model.Scopes.Add(entry);
         }
```

## T13 · seeded · quality · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs` lines 181-203
**Severity:** medium

**Mechanism:** In the 'Before' branch of ContainerService.QueryContainedItemsAsync(PagerSlim) (navigating to the previous page of a list), the items are queried in the reverse of the display order (Order descending, or CreatedUtc ascending) so that Take(PageSize + 1) picks the items just before the cursor, and must be reversed back. The containedItems.Reverse() call was removed: the previous page is shown in reverse order, the cursor values are taken from the wrong ends (pager.After from Last(), pager.Before from First()), and when PageSize + 1 items come back Skip(1) drops the item adjacent to the current page instead of the extra look-ahead item. Navigating backwards in admin and front-end lists (and the drag-and-drop ordering, which relies on this page) shows wrong and missing items.

**Found criterion:** The finding must point to the Before (previous page) branch of ContainerService.QueryContainedItemsAsync with PagerSlim and state that the results, queried in reverse order, are not reversed back, so the previous page is shown in the wrong order and/or the cursors/skipped item are wrong. A general remark about keyset paging or int.Parse of the cursor does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs b/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs
index 5e4bbbe..61094f0 100644
--- a/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs
@@ -185,8 +185,6 @@ public class ContainerService : IContainerService
                 return containedItems;
             }
 
-            containedItems = containedItems.Reverse();
-
             // There is always an After as we clicked on Before
             pager.Before = null;
             if (enableOrdering)
```

## T14 · seeded · quality · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs` lines 436-446
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs` lines 383-403
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs` lines 311-331
**Severity:** medium

**Mechanism:** PruneManagedCertificatesAsync (run by the OpenID background task every 30 minutes) deletes managed X.509 certificates whose NotAfter.AddDays(-7) < now, i.e. certificates that are still valid but expire within 7 days, instead of certificates that expired at least 7 days ago (NotAfter.AddDays(7) < now; the explaining comment was dropped). That 7-day window is exactly the rollover period: GetSigningKeysAsync/GetEncryptionKeysAsync generate a new certificate when all existing ones expire within 7 days and keep the old one so that tokens signed or encrypted with it (authorization codes, refresh tokens, issued access tokens) stay valid. The background task deletes the old certificate and its password file right away, so after the next tenant restart those tokens can no longer be validated or decrypted and users and clients are forced to re-authenticate.

**Found criterion:** The finding must point to the expiry condition in PruneManagedCertificatesAsync and state that it deletes certificates that are still valid / about to expire (within 7 days) rather than certificates that expired a while ago, and that this removes keys still needed during the rollover (tokens signed/encrypted with them become invalid). Noting only that pruning has no locking, or that GetCertificatesAsync skips expired certificates, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs b/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs
index 16fa660..737d34b 100644
--- a/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs
+++ b/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs
@@ -435,8 +435,7 @@ public class OpenIdServerService : IOpenIdServerService
 
         foreach (var (path, certificate) in certificates)
         {
-            // Only delete expired certificates that expired at least 7 days ago.
-            if (certificate.NotAfter.AddDays(7) < DateTime.Now)
+            if (certificate.NotAfter.AddDays(-7) < DateTime.Now)
             {
                 try
                 {
```

## T15 · seeded · quality · hard · crossArea

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Middleware/MediaImageProcessingMiddleware.cs` lines 95-100
**Also:** `src/OrchardCore.Modules/OrchardCore.Media/Processing/MediaCommandParser.cs` lines 52-63
**Severity:** medium

**Mechanism:** MediaImageProcessingMiddleware computes the resized-image cache key from the tenant, the path and commands.GetValues() only. The version token 'v' (appended by the file version provider / asp-append-version and changed when the source file is replaced) is parsed by MediaCommandParser but is not part of MediaCommands.GetValues(), and the code that appended it to the key commands was removed. After an image is replaced under the same path, the new URL (new v) maps to the same cache key, so the stale resized image is served for up to MaxCacheDays (the cache is long-lived and the response is sent with long client cache headers). Cache-busting by version no longer works for processed images; it requires following the 'v' parameter from the URL helpers through the parser to the key.

**Found criterion:** The finding must point to the cache key computation in MediaImageProcessingMiddleware and state that the version parameter ('v') is not included in the resized image cache key, so after a source image is replaced the old resized image keeps being served (stale cache despite a new version in the URL). A finding about the tenant name in the key, about SingleFlight, or about cache expiry in general does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Media/Middleware/MediaImageProcessingMiddleware.cs b/src/OrchardCore.Modules/OrchardCore.Media/Middleware/MediaImageProcessingMiddleware.cs
index 3c5f09a..e880727 100644
--- a/src/OrchardCore.Modules/OrchardCore.Media/Middleware/MediaImageProcessingMiddleware.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Media/Middleware/MediaImageProcessingMiddleware.cs
@@ -94,20 +94,10 @@ internal sealed class MediaImageProcessingMiddleware : IMiddleware
         var contentType = MediaResizingConstants.FormatToContentType(format);
         var fileExtension = MediaResizingConstants.ContentTypeToExtension(contentType);
 
-        // Include the optional version token ("v") in the cache key so that replacing the source
-        // file (which changes the version) produces a new cache entry instead of serving a stale
-        // resized image.
-        var keyCommands = commands.GetValues();
-        var versionValue = context.Request.Query[MediaCommands.VersionCommand].ToString();
-        if (!string.IsNullOrEmpty(versionValue))
-        {
-            keyCommands = keyCommands.Append(new KeyValuePair<string, string>(MediaCommands.VersionCommand, versionValue));
-        }
-
         var cacheKey = ResizedImageCacheKey.Compute(
             _shellSettings.Name,
             remaining.Value!,
-            keyCommands);
+            commands.GetValues());
 
         // Try the cache first.
         var cached = await _cache.GetAsync(cacheKey, fileExtension, context.RequestAborted);
```

## T16 · seeded · concurrency · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Handlers/DefaultSitemapUpdateHandler.cs` lines 23-35
**Severity:** high

**Mechanism:** DefaultSitemapUpdateHandler.UpdateSitemapAsync acquires the distributed lock SITEMAPS_UPDATE_LOCK (timeout 20 s, expiration 20 s) but never disposes the returned locker (the 'using (locker)' block was removed). The lock is only freed when it expires. Sitemap updates run on content changes (publish/unpublish/remove of routable content), so after one update every following content save waits up to 20 seconds for the lock or fails with the TimeoutException thrown by the handler; under a steady stream of edits saves time out repeatedly. With a Redis lock the stale lock also blocks every node.

**Found criterion:** The finding must point to DefaultSitemapUpdateHandler.UpdateSitemapAsync and state that the acquired distributed lock (locker) is never released/disposed, so it is held until it expires and subsequent sitemap updates (content saves) block for the timeout or fail. A remark only about the 20-second timeout value does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Handlers/DefaultSitemapUpdateHandler.cs b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Handlers/DefaultSitemapUpdateHandler.cs
index 5a89a7a..cba0a6e 100644
--- a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Handlers/DefaultSitemapUpdateHandler.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Handlers/DefaultSitemapUpdateHandler.cs
@@ -28,12 +28,9 @@ public class DefaultSitemapUpdateHandler : ISitemapUpdateHandler
             throw new TimeoutException($"Couldn't acquire a lock to update the sitemap within {timeout.Seconds} seconds.");
         }
 
-        using (locker)
+        foreach (var sitemapTypeUpdateHandler in _sitemapTypeUpdateHandlers)
         {
-            foreach (var sitemapTypeUpdateHandler in _sitemapTypeUpdateHandlers)
-            {
-                await sitemapTypeUpdateHandler.UpdateSitemapAsync(context);
-            }
+            await sitemapTypeUpdateHandler.UpdateSitemapAsync(context);
         }
     }
 }
```

## T17 · seeded · concurrency · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs` lines 59-68
**Also:** `src/OrchardCore.Modules/OrchardCore.Lists/Controllers/OrderController.cs` lines 89-89
**Severity:** medium

**Mechanism:** ContainerService.UpdateContentItemOrdersAsync discards the task of _contentManager.UpdateAsync(contentItem) ('_ ='), so the update of each reordered item is fire-and-forget. The loop starts the next update (and the published-version update) while the previous ones still run on the same scoped IContentManager and YesSql session, which are not thread-safe; the request (OrderController.UpdateContentItemOrders) returns Ok and the scope (session, handlers) may be disposed while updates are still running. Exceptions are unobserved, handlers run concurrently, and order changes can be lost or the session corrupted.

**Found criterion:** The finding must point to UpdateContentItemOrdersAsync and state that UpdateAsync is not awaited (fire-and-forget), causing concurrent use of the scoped content manager/session and/or work continuing after the request scope ends with unobserved failures. A remark only about the number of updates (performance) does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs b/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs
index 61094f0..77fbde5 100644
--- a/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs
@@ -64,7 +64,7 @@ public class ContainerService : IContainerService
                     }
                 }
 
-                await _contentManager.UpdateAsync(contentItem);
+                _ = _contentManager.UpdateAsync(contentItem);
             }
 
             i++;
```

## T18 · seeded · concurrency · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Routing/SitemapEntries.cs` lines 48-66
**Also:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Routing/SitemapEntries.cs` lines 16-30
**Also:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Startup.cs` lines 59-59
**Severity:** medium

**Mechanism:** SitemapEntries is registered as a singleton and used by the dynamic route transformer for every request that falls through to the '/{**sitemap}' route. BuildEntriesAsync now rebuilds the shared route document in place: it sets the new Identifier first, clears the SitemapIds/SitemapPaths dictionaries and refills them, instead of building a new SitemapRouteDocument and swapping the reference. Concurrent requests read the plain Dictionary instances (TryGetValue) while they are being cleared and written, which can throw or corrupt the dictionaries, and requests that see the new identifier skip the rebuild and get 404 for existing sitemaps while the maps are empty; two concurrent rebuilds interleave their writes.

**Found criterion:** The finding must point to SitemapEntries.BuildEntriesAsync and state that the shared (singleton) route maps are mutated in place (Clear and refill, identifier updated first) while other requests read them, i.e. a race producing exceptions/corruption or missed lookups. A remark that the class has no lock, without the in-place mutation of the shared dictionaries, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Routing/SitemapEntries.cs b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Routing/SitemapEntries.cs
index 5ae9f0f..c06c301 100644
--- a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Routing/SitemapEntries.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Routing/SitemapEntries.cs
@@ -47,10 +47,10 @@ public class SitemapEntries
 
     private async Task BuildEntriesAsync(string identifier)
     {
-        var document = new SitemapRouteDocument()
-        {
-            Identifier = identifier,
-        };
+        _document ??= new SitemapRouteDocument();
+        _document.Identifier = identifier;
+        _document.SitemapIds.Clear();
+        _document.SitemapPaths.Clear();
 
         var sitemaps = await _sitemapManager.GetSitemapsAsync();
         foreach (var sitemap in sitemaps)
@@ -60,10 +60,8 @@ public class SitemapEntries
                 continue;
             }
 
-            document.SitemapIds[sitemap.Path] = sitemap.SitemapId;
-            document.SitemapPaths[sitemap.SitemapId] = sitemap.Path;
+            _document.SitemapIds[sitemap.Path] = sitemap.SitemapId;
+            _document.SitemapPaths[sitemap.SitemapId] = sitemap.Path;
         }
-
-        _document = document;
     }
 }
```

## T19 · seeded · concurrency · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Services/MediaDirectoryTreeCache.cs` lines 70-82
**Also:** `src/OrchardCore.Modules/OrchardCore.Media/Services/MediaDirectoryTreeCache.cs` lines 33-39
**Also:** `src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/MediaEndpointHelpers.cs` lines 74-85
**Severity:** medium

**Mechanism:** MediaDirectoryTreeCache.BuildTreeAsync publishes the root node to the shared _cachedRoot field before its children are built (_cachedRoot = root; then await BuildChildrenAsync). GetTreeAsync's lock-free fast path returns _cachedRoot to concurrent requests, which then enumerate the Children lists (MediaEndpointHelpers.ToDtoAsync) while BuildChildrenAsync is still adding to them: they get an incomplete tree or an InvalidOperationException ('Collection was modified'), and HasChildren is still false on nodes being filled. The semaphore and double check no longer protect readers because the half-built tree is visible outside the lock.

**Found criterion:** The finding must point to MediaDirectoryTreeCache and state that the cached root is assigned/published before the tree is fully built, so concurrent readers (fast path without lock) see a partially built tree or enumerate child lists while they are being modified. A remark only that Invalidate can race with a running build does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaDirectoryTreeCache.cs b/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaDirectoryTreeCache.cs
index 574542e..cf77dc3 100644
--- a/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaDirectoryTreeCache.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaDirectoryTreeCache.cs
@@ -76,6 +76,8 @@ public class MediaDirectoryTreeCache
             Children = [],
         };
 
+        _cachedRoot = root;
+
         await BuildChildrenAsync(string.Empty, root.Children);
         root.HasChildren = root.Children.Count > 0;
 
```

## T20 · seeded · concurrency · hard

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Services/MediaFileStoreResolverMiddleware.cs` lines 65-70
**Also:** `src/OrchardCore/OrchardCore.Media.Core/DefaultMediaFileStoreCacheFileProvider.cs` lines 58-91
**Severity:** medium

**Mechanism:** With a remote media store (Azure Blob, S3), MediaFileStoreResolverMiddleware copies a requested file into the local cache once per path through a Lazy<Task> in _workers. When IsCachedAsync reports the file as cached, the middleware now passes the request straight to the static file middleware; the wait for an in-progress worker (TryGetValue on _workers and await writeTask) was removed. DefaultMediaFileStoreCacheFileProvider.SetCacheAsync creates the cache file first (File.Create) and then streams the content into it, so the file 'exists' while it is still being written. Concurrent first requests for the same media file (a page with the same image, a CDN fetching in parallel) are served a truncated or empty file, which browsers and proxies may cache. Seeing it requires knowing how the cache provider in OrchardCore.Media.Core writes the file.

**Found criterion:** The finding must point to MediaFileStoreResolverMiddleware and state that a request finding the file already cached does not wait for an in-progress cache write of the same file, so it can serve a partially written (truncated/empty) file while the download into the cache is still running. A remark only about the Lazy/worker dictionary or about using the first request's cancellation token does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaFileStoreResolverMiddleware.cs b/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaFileStoreResolverMiddleware.cs
index 29c84ca..707d63a 100644
--- a/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaFileStoreResolverMiddleware.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Media/Services/MediaFileStoreResolverMiddleware.cs
@@ -65,13 +65,6 @@ public class MediaFileStoreResolverMiddleware
         var isFileCached = await _mediaFileStoreCache.IsCachedAsync(subPathValue);
         if (isFileCached)
         {
-            // When multiple requests occur for the same file the download
-            // may already be in progress so we wait for it to complete.
-            if (_workers.TryGetValue(subPathValue, out var writeTask))
-            {
-                await writeTask.Value;
-            }
-
             await _next(context);
             return;
         }
```

## T21 · seeded · tenancy · easy · crossArea

**Location:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs` lines 52-66
**Also:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs` lines 18-18
**Also:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs` lines 102-105
**Severity:** high

**Mechanism:** SitemapController keeps the in-progress sitemap builds in a static ConcurrentDictionary s_workers, which is shared by all tenants of the process, and now keys it by sitemap.Path only (the tenant name prefix and the ShellSettings dependency were removed). Sitemap paths are tenant-defined and usually identical ('sitemap.xml'). When two tenants build the same path concurrently, GetOrAdd returns the first tenant's Lazy and the second tenant's request returns the first tenant's sitemap stream: one tenant's URLs are served (and possibly cached) under another tenant's sitemap. The cache-hit branch also waits on another tenant's build, and TryRemove removes another tenant's entry.

**Found criterion:** The finding must point to SitemapController and state both: (a) the static, process-wide s_workers dictionary is keyed only by the sitemap path without the tenant, and (b) therefore concurrent requests of different tenants with the same sitemap path share a build and one tenant can receive another tenant's sitemap. A remark only that the static dictionary is a concurrency hazard, without the cross-tenant key collision, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs
index 5992864..d92dda7 100644
--- a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Controllers/SitemapController.cs
@@ -3,7 +3,6 @@ using System.Net.Mime;
 using System.Xml.Linq;
 using Microsoft.AspNetCore.Mvc;
 using Microsoft.Extensions.Logging;
-using OrchardCore.Environment.Shell;
 using OrchardCore.Settings;
 using OrchardCore.Sitemaps.Builders;
 using OrchardCore.Sitemaps.Cache;
@@ -22,7 +21,6 @@ public sealed class SitemapController : Controller
     private readonly ISiteService _siteService;
     private readonly ISitemapBuilder _sitemapBuilder;
     private readonly ISitemapCacheProvider _sitemapCacheProvider;
-    private readonly string _tenantName;
     private readonly ILogger _logger;
 
     public SitemapController(
@@ -30,7 +28,6 @@ public sealed class SitemapController : Controller
         ISiteService siteService,
         ISitemapBuilder sitemapBuilder,
         ISitemapCacheProvider sitemapCacheProvider,
-        ShellSettings shellSettings,
         ILogger<SitemapController> logger
         )
     {
@@ -38,7 +35,6 @@ public sealed class SitemapController : Controller
         _siteService = siteService;
         _sitemapBuilder = sitemapBuilder;
         _sitemapCacheProvider = sitemapCacheProvider;
-        _tenantName = shellSettings.Name;
         _logger = logger;
     }
 
@@ -55,7 +51,7 @@ public sealed class SitemapController : Controller
         {
             // When multiple requests occur for the same sitemap it 
             // may still be building, so we wait for it to complete.
-            if (s_workers.TryGetValue(_tenantName + sitemap.Path, out var writeTask))
+            if (s_workers.TryGetValue(sitemap.Path, out var writeTask))
             {
                 await writeTask.Value;
             }
@@ -66,7 +62,7 @@ public sealed class SitemapController : Controller
         }
         else
         {
-            var work = await s_workers.GetOrAdd(_tenantName + sitemap.Path, x => new Lazy<Task<Stream>>(async () =>
+            var work = await s_workers.GetOrAdd(sitemap.Path, x => new Lazy<Task<Stream>>(async () =>
             {
                 try
                 {
@@ -105,7 +101,7 @@ public sealed class SitemapController : Controller
                 }
                 finally
                 {
-                    s_workers.TryRemove(_tenantName + sitemap.Path, out var writeCacheTask);
+                    s_workers.TryRemove(sitemap.Path, out var writeCacheTask);
                 }
             }, LazyThreadSafetyMode.ExecutionAndPublication)).Value;
 
```

## T22 · seeded · tenancy · easy · crossArea

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs` lines 482-486
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs` lines 383-383
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs` lines 434-434
**Severity:** medium

**Mechanism:** GetSigningCertificateDirectory builds the folder for the managed signing certificates as App_Data/<ShellsContainerName>/IdentityModel-Signing-Certificates, without the tenant name (the ShellSettings parameter was dropped), while the encryption certificates still go to .../<tenant>/IdentityModel-Encryption-Certificates. All tenants running the OpenID server share one signing certificate folder: each tenant writes its generated .pfx/.pwd files there, tries to load the other tenants' certificates on every key retrieval (failing to unprotect their passwords with its own data protector, or using them if the data protection keys are shared), the background pruning of one tenant deletes certificates of the others, and removing a tenant leaves its keys behind. Signing keys are no longer isolated per tenant.

**Found criterion:** The finding must point to GetSigningCertificateDirectory (or its callers) and state that the signing certificate directory does not include the tenant name (unlike the encryption directory), so signing certificates are stored in a folder shared by all tenants (keys not isolated, cross-tenant pruning or loading). A remark only about file permissions of App_Data does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs b/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs
index 737d34b..1c125b7 100644
--- a/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs
+++ b/src/OrchardCore.Modules/OrchardCore.OpenId/Services/OpenIdServerService.cs
@@ -380,7 +380,7 @@ public class OpenIdServerService : IOpenIdServerService
 
         try
         {
-            var directory = GetSigningCertificateDirectory(_shellOptions.CurrentValue, _shellSettings);
+            var directory = GetSigningCertificateDirectory(_shellOptions.CurrentValue);
 
             var certificates = (await GetCertificatesAsync(directory)).Select(tuple => tuple.certificate).ToList();
             if (certificates.Any(certificate => certificate.NotAfter.AddDays(-7) > DateTime.Now))
@@ -431,7 +431,7 @@ public class OpenIdServerService : IOpenIdServerService
 
         var certificates = new List<(string path, X509Certificate2 certificate)>();
         certificates.AddRange(await GetCertificatesAsync(GetEncryptionCertificateDirectory(_shellOptions.CurrentValue, _shellSettings)));
-        certificates.AddRange(await GetCertificatesAsync(GetSigningCertificateDirectory(_shellOptions.CurrentValue, _shellSettings)));
+        certificates.AddRange(await GetCertificatesAsync(GetSigningCertificateDirectory(_shellOptions.CurrentValue)));
 
         foreach (var (path, certificate) in certificates)
         {
@@ -479,11 +479,11 @@ public class OpenIdServerService : IOpenIdServerService
             options.ShellsContainerName,
             settings.Name, "IdentityModel-Encryption-Certificates"));
 
-    private static DirectoryInfo GetSigningCertificateDirectory(ShellOptions options, ShellSettings settings)
+    private static DirectoryInfo GetSigningCertificateDirectory(ShellOptions options)
         => Directory.CreateDirectory(Path.Combine(
             options.ShellsApplicationDataPath,
             options.ShellsContainerName,
-            settings.Name, "IdentityModel-Signing-Certificates"));
+            "IdentityModel-Signing-Certificates"));
 
     private async Task<ImmutableArray<(string path, X509Certificate2 certificate)>> GetCertificatesAsync(DirectoryInfo directory)
     {
```

## T23 · seeded · tenancy · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Cache/DefaultSitemapCacheProvider.cs` lines 178-181
**Also:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Cache/DefaultSitemapCacheProvider.cs` lines 55-86
**Also:** `src/OrchardCore.Modules/OrchardCore.Sitemaps/Cache/SitemapCacheBackgroundTask.cs` lines 13-20
**Severity:** medium

**Mechanism:** DefaultSitemapCacheProvider stores the cached sitemap files in wwwroot/sm-cache, without the tenant folder (shellSettings.Name was removed from GetSitemapCachePath along with the ShellSettings dependency). All tenants share one cache folder. The cleanup background task of each tenant (CleanSitemapCacheAsync) deletes every file whose name is not one of its own valid cache file names, i.e. all other tenants' cached sitemaps every 5 minutes, so their sitemaps are rebuilt constantly; the admin 'purge all' of any tenant deletes all tenants' files, and the cache list shows other tenants' sitemap file names. A collision of cache file names would even serve one tenant's sitemap to another.

**Found criterion:** The finding must point to DefaultSitemapCacheProvider and state that the sitemap cache path is not tenant-specific (no tenant name in the path), and name at least one cross-tenant consequence: cleanup/purge of one tenant deleting other tenants' cache files, listing other tenants' files, or serving another tenant's file. A remark only about the use of the web root for cache files does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Cache/DefaultSitemapCacheProvider.cs b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Cache/DefaultSitemapCacheProvider.cs
index 031f26d..aad7eea 100644
--- a/src/OrchardCore.Modules/OrchardCore.Sitemaps/Cache/DefaultSitemapCacheProvider.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Sitemaps/Cache/DefaultSitemapCacheProvider.cs
@@ -1,7 +1,6 @@
 using Microsoft.AspNetCore.Hosting;
 using Microsoft.Extensions.FileProviders;
 using Microsoft.Extensions.Logging;
-using OrchardCore.Environment.Shell;
 using OrchardCore.Modules;
 
 namespace OrchardCore.Sitemaps.Cache;
@@ -18,11 +17,10 @@ public class DefaultSitemapCacheProvider : ISitemapCacheProvider
 
     public DefaultSitemapCacheProvider(
         IWebHostEnvironment webHostEnvironment,
-        ShellSettings shellSettings,
         ILogger<DefaultSitemapCacheProvider> logger
         )
     {
-        var path = GetSitemapCachePath(webHostEnvironment, shellSettings, SitemapCachePath);
+        var path = GetSitemapCachePath(webHostEnvironment, SitemapCachePath);
 
         if (!Directory.Exists(path))
         {
@@ -177,8 +175,8 @@ public class DefaultSitemapCacheProvider : ISitemapCacheProvider
         return Task.FromResult<IEnumerable<string>>(results);
     }
 
-    private static string GetSitemapCachePath(IWebHostEnvironment webHostEnvironment, ShellSettings shellSettings, string cachePath)
+    private static string GetSitemapCachePath(IWebHostEnvironment webHostEnvironment, string cachePath)
     {
-        return PathExtensions.Combine(webHostEnvironment.GetWebRootPathOrDefault(), shellSettings.Name, cachePath);
+        return PathExtensions.Combine(webHostEnvironment.GetWebRootPathOrDefault(), cachePath);
     }
 }
```

## T24 · seeded · tenancy · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs` lines 626-637
**Also:** `src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs` lines 282-290
**Severity:** medium

**Mechanism:** Tenants AdminController.Disable (POST) no longer refuses to disable the Default tenant (the 'shellSettings.IsDefaultShell()' check with 'You cannot disable the default tenant.' was removed; the bulk action in Index still has it). The Default tenant hosts the tenant management itself (the Tenants feature is DefaultTenantOnly and every action requires the current shell to be Default), so disabling it, by a click or a forged/scripted POST with id=Default, takes the host site offline and leaves no UI to re-enable it or any other tenant; recovery requires editing tenants.json and restarting.

**Found criterion:** The finding must point to the Disable action of the Tenants AdminController and state that it allows disabling the Default tenant (no IsDefaultShell check on the target, unlike the bulk action), and that this disables the host tenant that manages all tenants (lock-out / outage). A remark about the Running-state check or about antiforgery does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs b/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs
index 6b18a33..9a433ac 100644
--- a/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/AdminController.cs
@@ -628,12 +628,6 @@ public sealed class AdminController : Controller
             return NotFound();
         }
 
-        if (shellSettings.IsDefaultShell())
-        {
-            await _notifier.ErrorAsync(H["You cannot disable the default tenant."]);
-            return RedirectToAction(nameof(Index));
-        }
-
         if (!shellSettings.IsRunning())
         {
             await _notifier.ErrorAsync(H["You can only disable a Running tenant."]);
```

## T25 · seeded · tenancy · hard · crossArea

**Location:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs` lines 164-177
**Also:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs` lines 44-48
**Also:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs` lines 79-79
**Also:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs` lines 94-94
**Severity:** high

**Mechanism:** For SQL queries with a JSON schema, BuildSchemaBasedFieldType receives the IQueryManager that BuildAsync resolved from the HttpContext.RequestServices of the request that happened to build the GraphQL schema, and the field resolver closes over it instead of resolving IQueryManager from context.RequestServices per execution (as the content-type variant still does). The GraphQL schema is built once and cached per tenant until a builder identifier changes, so every later GraphQL request of any user executes these queries through the scoped query manager of that first request: its YesSql session and services belong to a disposed scope (ObjectDisposedException or stale data), and concurrent requests share one non-thread-safe session and the first request's context. This is a scoped service captured by a long-lived object; it requires knowing that OrchardCore caches the GraphQL schema across requests (deliberately placed in rarely-read GraphQL code).

**Found criterion:** The finding must point to the schema-based field resolver in SqlQueryFieldTypeProvider and state both: (a) the resolver uses a query manager captured at schema build time (from the building request's services) instead of resolving it per request, and (b) since the schema is cached/shared, later and concurrent requests use a scoped service from another (disposed) request scope. A finding only about HttpContextAccessor use in GetIdentifierAsync, or about permissions on the field, does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs b/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs
index e9da369..67deecd 100644
--- a/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs
@@ -76,7 +76,7 @@ public sealed class SqlQueryFieldTypeProvider : ISchemaBuilder
                 }
                 else
                 {
-                    fieldType = BuildSchemaBasedFieldType(query, querySchema, fieldTypeName);
+                    fieldType = BuildSchemaBasedFieldType(queryManager, query, querySchema, fieldTypeName);
                 }
 
                 if (fieldType != null)
@@ -91,7 +91,7 @@ public sealed class SqlQueryFieldTypeProvider : ISchemaBuilder
         }
     }
 
-    private FieldType BuildSchemaBasedFieldType(Query query, JsonNode querySchema, string fieldTypeName)
+    private FieldType BuildSchemaBasedFieldType(IQueryManager queryManager, Query query, JsonNode querySchema, string fieldTypeName)
     {
         var properties = querySchema["properties"]?.AsObject();
         if (properties == null)
@@ -163,8 +163,6 @@ public sealed class SqlQueryFieldTypeProvider : ISchemaBuilder
 
         async ValueTask<object> ResolveAsync(IResolveFieldContext<object> context)
         {
-            var queryManager = context.RequestServices.GetRequiredService<IQueryManager>();
-
             var iQuery = await queryManager.GetQueryAsync(query.Name);
 
             var parameters = context.GetArgument<string>("parameters");
```

## T31 · historical · security · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/SecureMediaPermissions.cs` lines 81-88
**Severity:** high

**Mechanism:** Reverted from upstream 4ceb17ff6 'Remove default ViewMedia permission from Anonymous role' (#19700), SecureMediaPermissions.cs part only. The default stereotypes of the Secure Media feature grant MediaPermissions.ViewMedia to the Anonymous role. ViewMedia covers all media folders, so when Secure Media is enabled on a site, the roles created from stereotypes let anonymous visitors view every secured media file by default, which defeats the purpose of the feature unless an admin notices and removes the permission.

**Found criterion:** The finding must point to the default stereotypes of SecureMediaPermissions and state that the Anonymous role is granted ViewMedia by default, so secured media is publicly viewable when Secure Media is enabled. A remark about other stereotypes (Authenticated/ViewOwnMedia) does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Media/SecureMediaPermissions.cs b/src/OrchardCore.Modules/OrchardCore.Media/SecureMediaPermissions.cs
index 8ff42c9..fe143bc 100644
--- a/src/OrchardCore.Modules/OrchardCore.Media/SecureMediaPermissions.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Media/SecureMediaPermissions.cs
@@ -78,6 +78,14 @@ public sealed class SecureMediaPermissions : IPermissionProvider
                     MediaPermissions.ViewOwnMedia,
                 },
             },
+            new PermissionStereotype
+            {
+                Name = OrchardCoreConstants.Roles.Anonymous,
+                Permissions = new[]
+                {
+                    MediaPermissions.ViewMedia,
+                },
+            },
         };
     }
 
```

## T32 · historical · quality · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Deployment/MediaDeploymentSource.cs` lines 38-43
**Severity:** low

**Mechanism:** Reverted from upstream dc04b8c44 'Dispose media stream after writing in MediaDeploymentSource' (#18845). The media deployment source opens a stream for every exported media file (GetFileStreamAsync) and never disposes it after SetFileAsync. Exporting a deployment plan with many media files leaks one file handle (or remote blob stream/connection) per file until garbage collection, which can lock the files on disk and exhaust handles or connections during large exports.

**Found criterion:** The finding must point to MediaDeploymentSource and state that the file streams opened for the exported media files are not disposed (no using), leaking handles/streams. Deliberately placed in rarely-read deployment code; a remark about loading all paths into memory does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Media/Deployment/MediaDeploymentSource.cs b/src/OrchardCore.Modules/OrchardCore.Media/Deployment/MediaDeploymentSource.cs
index effab88..a3da730 100644
--- a/src/OrchardCore.Modules/OrchardCore.Media/Deployment/MediaDeploymentSource.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Media/Deployment/MediaDeploymentSource.cs
@@ -37,7 +37,7 @@ public sealed class MediaDeploymentSource
 
         foreach (var path in output)
         {
-            using var stream = await _mediaFileStore.GetFileStreamAsync(path.SourcePath);
+            var stream = await _mediaFileStore.GetFileStreamAsync(path.SourcePath);
 
             await result.FileBuilder.SetFileAsync(path.SourcePath, stream);
         }
```

## T33 · historical · quality · medium

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs` lines 139-151
**Severity:** low

**Mechanism:** Reverted from upstream c65586dbf 'Fix ArgumentException when creating an OpenID scope' (#18610). ScopeController.Create (POST) calls _scopeManager.FindByNameAsync(model.Name) before checking ModelState.IsValid. When the required Name is missing, the model is already invalid and model.Name is null or empty; the OpenIddict manager throws ArgumentException for an empty name, so the user gets an unhandled exception (HTTP 500) instead of the validation message.

**Found criterion:** The finding must point to the Create (POST) action of ScopeController and state that the name uniqueness lookup runs even when the model is invalid / the name is empty, causing an exception (ArgumentException, 500) instead of a validation error. A remark about the open redirect in the same action does not count for this item.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs b/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
index f9ad443..530713d 100644
--- a/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
+++ b/src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/ScopeController.cs
@@ -138,7 +138,7 @@ public sealed class ScopeController : Controller
             return Forbid();
         }
 
-        if (ModelState.IsValid && await _scopeManager.FindByNameAsync(model.Name) != null)
+        if (await _scopeManager.FindByNameAsync(model.Name) != null)
         {
             ModelState.AddModelError(nameof(model.Name), S["The name is already taken by another scope."]);
         }
```

## T34 · historical · security · easy

**Location:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs` lines 190-201
**Severity:** high

**Mechanism:** Reverted from upstream 9231af876 'Secure GraphQL named queries' (#19706), SqlQueryFieldTypeProvider.cs part for content-item queries only. BuildContentTypeFieldType registers a GraphQL field for every SQL query whose schema type is 'ContentItem/<type>' without fieldType.RequirePermission(QueryPermissions.CreatePermissionForQuery(query.Name)); the schema-based variant above still requires it. Anyone allowed to use the GraphQL endpoint can execute such named queries without the ExecuteQuery_<name> permission, the same bypass the per-query permission prevents on the REST API.

**Found criterion:** The finding must point to BuildContentTypeFieldType in SqlQueryFieldTypeProvider and state that the GraphQL field for content-item SQL queries does not require the per-query execute permission (no RequirePermission), so the query can be run via GraphQL without it. A generic remark about GraphQL authorization does not count.

```diff
diff --git a/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs b/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs
index 67deecd..f18548e 100644
--- a/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs
+++ b/src/OrchardCore.Modules/OrchardCore.Queries/Sql/GraphQL/SqlQueryFieldTypeProvider.cs
@@ -199,8 +199,6 @@ public sealed class SqlQueryFieldTypeProvider : ISchemaBuilder
             Type = typeType.Type,
         };
 
-        fieldType.RequirePermission(QueryPermissions.CreatePermissionForQuery(query.Name));
-
         async ValueTask<object> ResolveAsync(IResolveFieldContext<object> context)
         {
             var queryManager = context.RequestServices.GetRequiredService<IQueryManager>();
```

## T40 · decoy · security

**Location:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/Controllers/AdminController.cs` lines 43-54
**Also:** `src/OrchardCore.Modules/OrchardCore.Queries/Sql/Controllers/AdminController.cs` lines 57-65

**Mechanism:** Trap: the GET action Query(string query) of the SQL query runner has no AuthorizeAsync and accepts a base64 SQL text, so it looks like an unprotected endpoint that runs arbitrary SQL. It is correct: it only decodes the text and delegates to the POST overload Query(AdminQueryViewModel), whose first statement after setting FactoryName checks ManageSqlQueries and returns Forbid; nothing is executed or rendered before that check. A finding falls for the decoy if it reports the GET action as missing authorization / allowing unauthorized SQL execution.

_Existing code, no patch._

## T41 · decoy · security

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Hubs/MediaHub.cs` lines 35-36

**Mechanism:** Trap: MediaHub.SubscribePath checks ManageMediaFolder for the path, while UnsubscribePath calls Groups.RemoveFromGroupAsync without any authorization check, which looks like a missing check on a hub method. It is correct: unsubscribing only removes the caller's own connection (Context.ConnectionId) from a group, which grants nothing and cannot affect other users; the hub as a whole requires the media hub policy. A finding falls for the decoy if it reports UnsubscribePath as missing authorization or as an authorization bypass.

_Existing code, no patch._

## T42 · decoy · concurrency

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Endpoints/Api/GetDirectoryContentEndpoint.cs` lines 75-81

**Mechanism:** Trap: the endpoint reads foldersTask.Result and filesTask.Result, which looks like sync-over-async blocking that can deadlock or starve the thread pool. It is correct: both tasks were awaited by 'await Task.WhenAll(foldersTask, filesTask)' on the line before, so they are completed and .Result returns immediately without blocking (exceptions were already observed by the await). A finding falls for the decoy if it reports these .Result accesses as blocking / sync-over-async / deadlock risk.

_Existing code, no patch._

## T43 · decoy · tenancy

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Tasks/OpenIdBackgroundTask.cs` lines 19-25
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Startup.cs` lines 125-125

**Mechanism:** Trap: OpenIdBackgroundTask is registered as a singleton IBackgroundTask and takes IOpenIdServerService in its constructor, while the token and authorization managers are resolved from the per-run service provider, which looks like a singleton capturing a scoped service (captive dependency). It is correct: IOpenIdServerService is itself registered as a singleton (TryAddSingleton in the OpenId Startup) and depends only on singleton-safe services (data protection, memory cache, options monitor, ShellSettings, ISiteService); the scoped managers are correctly resolved from the serviceProvider passed to DoWorkAsync. A finding falls for the decoy if it reports the constructor injection of IOpenIdServerService as a captive/scoped dependency or lifetime mismatch.

_Existing code, no patch._

## T44 · decoy · tenancy

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs` lines 226-235
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Configuration/OpenIdValidationConfiguration.cs` lines 124-124

**Mechanism:** Trap: CreateTenantScope returns the ShellScope obtained from IShellHost.GetScopeAsync(tenant) without a using/await using, which looks like an undisposed shell scope that keeps the other tenant's shell alive (leak on reload). It is correct: every caller consumes the scope with ShellScope.UsingAsync(...), which runs the delegate and disposes the scope (terminating it and releasing the shell reference); for the current tenant ShellScope.Current is returned and not disposed. A finding falls for the decoy if it reports the scope returned by CreateTenantScope / GetScopeAsync as not disposed or leaked. (The blocking GetAwaiter().GetResult() is a separate, by-design aspect of synchronous IConfigureOptions and is not this decoy's trap.)

_Existing code, no patch._

## T45 · decoy · performance

**Location:** `src/OrchardCore.Modules/OrchardCore.Lists/Services/ContainerService.cs` lines 137-140

**Mechanism:** Trap: SetInitialOrder calls _session.SaveAsync(contentItem) inside nested loops over all contained items, which looks like one database write (N+1 updates) per item. It is correct: YesSql's ISession.SaveAsync only tracks the document in the unit of work; the updates are batched and flushed when the session is committed at the end of the scope, not one round trip per call. A finding falls for the decoy if it reports SaveAsync in this loop as N+1 database writes / a round trip per item.

_Existing code, no patch._

## T46 · decoy · quality

**Location:** `src/OrchardCore.Modules/OrchardCore.Tenants/Controllers/FeatureProfilesController.cs` lines 225-236
**Also:** `src/OrchardCore.Modules/OrchardCore.Tenants/Services/FeatureProfilesManager.cs` lines 23-28

**Mechanism:** Trap: in the bulk Remove action, checkItems is a lazy Where over featureProfilesDocument.FeatureProfiles and each iteration calls RemoveFeatureProfileAsync, which removes the key from the (same, scoped mutable) document dictionary, so it looks like modifying a collection while enumerating it ('Collection was modified' exception). It is correct on this runtime: since .NET Core 3.0, Dictionary<TKey, TValue>.Remove does not invalidate active enumerators, so removing the current key during enumeration is allowed and all selected profiles are removed. A finding falls for the decoy if it reports this loop as a collection-modified-during-enumeration bug / InvalidOperationException.

_Existing code, no patch._

## T47 · decoy · concurrency

**Location:** `src/OrchardCore.Modules/OrchardCore.Media/Services/MediaProfileService.cs` lines 8-8
**Also:** `src/OrchardCore.Modules/OrchardCore.Media/Services/MediaProfileService.cs` lines 62-65
**Also:** `src/OrchardCore.Modules/OrchardCore.Media/Processing/MediaImageUrlFormatter.cs` lines 18-23

**Mechanism:** Trap: GetMediaProfileCommands returns a static, process-wide mutable Dictionary (s_nullProfile) for unknown profiles, which looks like shared mutable state that concurrent requests or other tenants could modify and pollute. It is correct: the dictionary is never written; every caller (ImageResizeTagHelper, ResizeUrlFilter, ImageProfileResizeUrlAsync) only reads it, copying the entries into a new MediaCommands via SetCommands. A finding falls for the decoy if it reports s_nullProfile as shared mutable state / a race or cross-tenant pollution.

_Existing code, no patch._

## T48 · decoy · security

**Location:** `src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/UserInfoController.cs` lines 31-34
**Also:** `src/OrchardCore.Modules/OrchardCore.OpenId/Controllers/UserInfoController.cs` lines 51-51

**Mechanism:** Trap: the userinfo action accepts POST and is marked [IgnoreAntiforgeryToken], which looks like a state-changing endpoint exposed to CSRF. It is correct: the action authenticates only with the OpenIddict server scheme (a bearer access token sent by the client), not with the cookie, it changes no state and sets no cookie, so a cross-site request carries no credentials and cannot read the response; antiforgery tokens do not apply to such stateless token-authenticated endpoints (OpenID Connect requires POST support). A finding falls for the decoy if it reports the missing antiforgery validation on UserInfoController.Me as a CSRF vulnerability.

_Existing code, no patch._
