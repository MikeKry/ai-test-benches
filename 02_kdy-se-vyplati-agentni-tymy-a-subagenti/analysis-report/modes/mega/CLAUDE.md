# Specialist references

The five references below describe what to look for in each analysis area.

# Reference: Security

## Scope

This reference covers flaws that let someone do or see something they should not: reading or changing data without the right permission, running script in another user's browser, injecting into SQL or file paths, abusing redirects, tricking a signed-in user into a request (CSRF), deserializing attacker-controlled types, leaking secrets, and weakening sign-in or token flows. The reviewer's question is always "who controls this input, and what can they reach with it?".

In scope:

- Authorization: `IAuthorizationService.AuthorizeAsync` calls, permission definitions in `IPermissionProvider`, default stereotypes, the `[Admin]` attribute, `[Authorize]`/`[AllowAnonymous]`, minimal API endpoints, display drivers that render or update protected data, GraphQL and REST entry points, background or workflow code that acts on behalf of a user.
- Request forgery: anti-forgery tokens, `[IgnoreAntiforgeryToken]`, `DisableAntiforgery()`, state-changing GET actions, CORS combined with cookie authentication.
- Output encoding: Razor (`@`, `Html.Raw`, `HtmlString`, `TagBuilder`), Liquid (default encoding, the `raw` filter, custom filters that return unencoded values), JavaScript and attribute contexts, the HTML sanitizer (`IHtmlSanitizerService`, the `sanitize_html` filter).
- Injection: YesSql query APIs vs raw SQL through `IDbConnectionAccessor`/Dapper/ADO.NET, identifier quoting with `ISqlDialect`, Lucene or Elasticsearch query strings built from input, regex built from input, XML parsing settings, command execution.
- Files: path traversal through `IFileStore`, `System.IO`, archive extraction, upload validation, how files are served back.
- Redirects and outbound requests: open redirects (`returnUrl`), SSRF through `HttpClient` calls to user-chosen URLs.
- Data handling: deserialization settings (System.Text.Json, Newtonsoft `TypeNameHandling`, `BinaryFormatter`), mass assignment through `TryUpdateModelAsync`, secrets in site settings or `appsettings`, Data Protection use, logging of credentials or personal data, error detail disclosure.
- Identity: password and token handling, user enumeration, OAuth 2.0 and OpenID Connect client and server flows (redirect URI checks, `state`, PKCE, token validation, client secrets, scopes).

Out of scope (belongs to another reference, report it there or not at all):

- Slow SQL, missing paging, N+1, caching cost: performance. A query without paging is a security issue only when it lets an unauthenticated caller exhaust the server cheaply, and even then rate limiting is usually the fix.
- Deadlocks, races, `async void`, unawaited tasks: concurrency. A race is a security finding only when it lets someone bypass a check (time-of-check/time-of-use on a permission or a quota).
- Cross-tenant leaks through static state, singleton lifetimes, cache keys without the tenant name: tenancy. Report them there even though the effect is a data leak, unless the leak is caused by a missing authorization check.
- Naming, duplication, null handling, logging style: quality. Swallowed exceptions are a security finding only when they turn a failed check into a pass (fail-open).

When a single defect fits two areas, report it once, in the area of its root cause.

## How to analyse

1. **Map the entry points first.** List every controller and action, every `MapGet`/`MapPost` endpoint, Razor Pages handlers, GraphQL fields and mutations, display drivers (`DisplayDriver<T>`, `ContentPartDisplayDriver<T>`, `SiteDisplayDriver<T>`), Liquid filters and tags, workflow activities and events, recipe and deployment steps, background tasks and event handlers. Note for each one how a request reaches it (route, verb, area prefix, `[Admin]`), what authentication scheme applies (cookie, API bearer, anonymous), and whether it changes state.
2. **Read the permission model of the module.** Open the `Permissions` class and its `IPermissionProvider`. Note which permissions exist, how they imply each other (the `impliedBy` array), whether any is marked security critical, and which roles get them by default through `GetDefaultStereotypes()`. A permission granted to `Anonymous` or `Authenticated` by default changes the risk of every action guarded by it.
3. **For each entry point, find the check that guards it.** Look for `AuthorizeAsync(User, SomePermission[, resource])` before any read of protected data and before any write. Confirm three things: the check exists on every path (including early returns, POST and GET variants, and AJAX handlers), it uses the right permission (edit vs view vs manage), and it passes the resource when the permission depends on owner or content type. Then confirm the code acts on the same object it checked.
4. **Follow untrusted data from source to sink.** Sources: route values, query strings, form fields, headers, cookies, uploaded file names and content, JSON bodies, content item fields edited by lower-privileged users, imported recipes, third-party callbacks, values read back from the database that someone else wrote. Sinks: HTML output, JavaScript blocks, attributes and URLs, SQL text, file paths, redirect targets, outbound URLs, deserializers, regex constructors, log messages, process start. Trace every hop; a value stored by one action and rendered by another (stored XSS) is the most common miss.
5. **Check output at the point of rendering.** For each view (`.cshtml`, `.liquid`) and each place that builds HTML in C#, identify which values are encoded automatically, which are emitted raw, and whether raw values passed through `IHtmlSanitizerService` or come only from trusted administrators.
6. **Check the data layer.** Prefer YesSql `ISession.Query<T, TIndex>(predicate)` and `QueryIndex<TIndex>`; these parameterize. Any SQL string assembled with concatenation or interpolation, any `ORDER BY` or table name taken from input, any `Where(string)` style overload fed with input, is a candidate.
7. **Check file and URL handling.** For every path or URL built from input, ask what happens with `..`, absolute paths, backslashes, encoded separators, `//host`, `/\host`, `javascript:` and non-HTTP schemes.
8. **Check configuration and secrets.** Read `Startup.cs`, options classes and settings drivers: anti-forgery and CORS configuration, cookie flags, JSON serializer settings, token validation parameters, whether secrets are protected with `IDataProtectionProvider` and kept out of editor views, logs and deployment exports.
9. **Decide exploitability before reporting.** State who the attacker is (anonymous, authenticated low-privilege user, editor, administrator), what they control, and what they gain. Drop findings that require an attacker who already has the power the bug would give them. Keep findings that a lower-privileged role can trigger against a higher one.
10. **Write the finding concretely.** File, member, the input, the missing or wrong control, the effect, and the minimal fix in OrchardCore idiom. One root cause per finding.

## Checklist

1. **Every action that reads or changes protected data calls `AuthorizeAsync` with a specific permission.**
   Plain `[Authorize]` only proves the user signed in; any registered user then passes.
2. **`[Admin]` is not treated as authorization for the action.**
   It routes the request into the admin area and the admin filter checks only `AccessAdminPanel`, which many roles hold; the action still needs its own permission.
3. **The check uses the correct permission for the operation.**
   Guarding a delete or publish with a view or edit permission lets a role do more than it was granted.
4. **Content-related checks pass the content item as the resource.**
   Calling `AuthorizeAsync(User, CommonPermissions.EditContent, contentItem)` lets owner-based ("own content") and per-type permissions apply; omitting the item checks a broader or wrong permission.
5. **The object checked is the object acted on.**
   Loading item A for the check and then updating item B (from another form field, or a re-read with a different id or version) bypasses the check.
6. **Identifiers in routes and forms are not trusted to imply ownership (IDOR).**
   An id the user can change must be re-authorized on the server for each request; hiding it in a hidden field changes nothing.
7. **Both GET (render) and POST (save) handlers are protected.**
   A protected editor whose POST handler lacks the check lets anyone submit the form directly.
8. **Display drivers check permission in both `EditAsync` and `UpdateAsync` when the data is sensitive.**
   Settings drivers and part drivers are composed into larger editors; a driver that skips the check leaks or accepts data through a screen guarded by a weaker permission.
9. **Minimal API endpoints marked `AllowAnonymous()` perform the permission check inside the handler.**
   OrchardCore API endpoints commonly allow anonymous at routing level and authorize in code; a handler missing that inner check is open.
10. **GraphQL fields, REST endpoints and AJAX handlers apply the same checks as the admin UI.**
    Alternate entry points are often added later and forget the permission the main screen enforces.
11. **Default stereotypes do not grant sensitive permissions to `Anonymous` or `Authenticated`.**
    A default grant applies on every new site and role setup, so a generous stereotype is a vulnerability out of the box.
12. **Permissions that allow privilege escalation are marked security critical and are not implied by weaker ones.**
    If "manage users" or "edit roles" is implied by an everyday permission, an editor can make themselves an administrator.
13. **Hard-coded role names (`User.IsInRole("Administrator")`) are not used instead of permissions.**
    Roles are renamable and tenant-specific; checks belong on permissions so the role editor stays authoritative.
14. **Failure paths deny rather than allow (fail closed).**
    A `catch` that returns success, a null user treated as allowed, or a missing setting that disables a check are all bypasses.
15. **State-changing actions are POST (or PUT/DELETE) and protected by anti-forgery.**
    OrchardCore validates anti-forgery globally for unsafe verbs; a GET that deletes, publishes or changes settings escapes that filter and is exploitable through a link or image.
16. **`[IgnoreAntiforgeryToken]` and `DisableAntiforgery()` appear only on endpoints that do not accept cookie authentication.**
    Disabling the token is fine for bearer-token APIs and protocol endpoints; on a cookie-authenticated form handler it reintroduces CSRF.
17. **Forms posted from custom views include the anti-forgery token.**
    The form tag helper adds it; hand-written `<form>` markup in Liquid or raw HTML, or JavaScript `fetch` calls, must send it explicitly or the global filter blocks them, and developers then "fix" it by disabling validation.
18. **CORS does not combine credentials with any-origin or reflected origins.**
    `AllowCredentials` together with an origin taken from the request lets any site read authenticated responses.
19. **User-controlled text is never emitted with `Html.Raw`, `new HtmlString(...)` or an unencoded `IHtmlContent` without sanitizing.**
    These bypass Razor's automatic encoding; the result is stored or reflected XSS.
20. **Liquid templates do not apply `raw` to values that lower-privileged users control.**
    Liquid output is HTML-encoded by default; `raw` turns that off. Untrusted HTML should go through `sanitize_html` before `raw`.
21. **Custom Liquid filters and tags do not return unencoded values for untrusted input.**
    A Fluid `StringValue` created with encoding disabled, or writing straight to the output, has the same effect as `raw`.
22. **Rich-text HTML from editors passes through `IHtmlSanitizerService` (or the sanitize setting stays enabled) before rendering.**
    Only users who are already trusted to run script (typically administrators) should be allowed to publish unsanitized HTML.
23. **Values placed inside `<script>` blocks, event handler attributes or inline styles use the encoder for that context.**
    HTML encoding does not protect a JavaScript string literal; serialize with `System.Text.Json` (which escapes HTML-sensitive characters by default) or use `JavaScriptEncoder`.
24. **URLs rendered into `href`, `src`, `action` or `formaction` are restricted to safe schemes.**
    Encoding does not stop `javascript:` or `data:` URLs; validate the scheme or require a relative URL.
25. **HTML built in C# uses `TagBuilder`, `HtmlContentBuilder.Append` or explicit `HtmlEncoder` calls, not string concatenation.**
    Interpolated strings wrapped in `HtmlString` are a classic XSS sink that code review misses because they look like markup.
26. **SQL is built with YesSql expressions or parameters, never by concatenating input.**
    YesSql predicates and Dapper anonymous parameters are bound; interpolation or `string.Format` into SQL text is injection.
27. **Identifiers (table, column, sort direction) taken from input are mapped through an allow list and quoted with `ISqlDialect`.**
    Parameters cannot bind identifiers, so sort and filter field names need a fixed mapping.
28. **Full-text and search engine query strings built from input are escaped or built with the engine's query objects.**
    Raw Lucene or Elasticsearch query syntax from users can bypass filters (for example a filter on published status or on the user's own items).
29. **File paths built from input cannot leave their intended root.**
    Strip or reject `..`, rooted paths and backslashes, or resolve with `Path.GetFullPath` and verify the prefix; `IFileStore.NormalizePath` only fixes slashes and does not remove `..`.
30. **Folder-based access rules (per-user folders, restricted folders) are enforced on the normalized path.**
    A check on the raw string `"users/bob/"` is bypassed with `users/bob/../alice/`.
31. **Archive extraction validates each entry's destination (zip slip).**
    Entries named `../../web.config` or with absolute paths write outside the target folder.
32. **Uploads are validated by an allow list of extensions, a size limit, and safe storage names.**
    Dangerous types (`.html`, `.svg`, `.js`, `.aspx`, `.config`) served from the site origin give stored XSS or code execution.
33. **Files served back to users send a correct `Content-Type`, `X-Content-Type-Options: nosniff`, and `Content-Disposition: attachment` when they are not meant to render.**
    Serving user content inline from the main origin lets it run with the site's cookies.
34. **Redirects to user-supplied URLs go through `LocalRedirect`, `Url.IsLocalUrl` or an allow list of hosts.**
    `Redirect(returnUrl)` sends users to phishing pages after login; `//evil.example` and `/\evil.example` look relative but are not.
35. **Outbound HTTP calls to URLs from input are restricted (SSRF).**
    Webhooks, URL fetchers and remote importers should block private, loopback and link-local addresses and non-HTTP schemes, and recheck after redirects.
36. **Deserializers never resolve types named in the payload unless the set of types is a fixed allow list.**
    Newtonsoft `TypeNameHandling` other than `None`, `BinaryFormatter`, `NetDataContractSerializer`, `LosFormatter` and `SoapFormatter` allow gadget chains leading to code execution.
37. **XML readers disable DTD processing and external entities.**
    `XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null }` prevents XXE and billion-laughs expansion.
38. **Model binding targets view models, not domain entities (no mass assignment).**
    `TryUpdateModelAsync(user)` lets a form post set `IsEnabled`, role names, owner or other fields the screen never showed.
39. **Secrets in site settings or documents are encrypted with a Data Protection protector and never round-tripped to the browser.**
    A password rendered back into an editor field is readable by anyone with that screen, and by anyone who can see a deployment export.
40. **Secrets are not hard-coded, logged, placed in exception messages, or included in recipes and deployment plans.**
    Logs and exports travel far further than the database and are rarely protected.
41. **Regular expressions built or run on input specify a timeout and do not embed raw input.**
    `Regex.Escape` prevents pattern injection; `matchTimeout` limits catastrophic backtracking (ReDoS).
42. **Security tokens, reset codes and nonces use `RandomNumberGenerator` and are compared in constant time.**
    `System.Random` and `Guid.NewGuid()` are not designed as secrets; `==` on token strings leaks timing.
43. **Passwords are handled through ASP.NET Core Identity (`UserManager`, `IPasswordHasher`), never stored or compared directly.**
    Custom hashing usually lacks salt, work factor or upgrade paths.
44. **Login, registration and password reset responses do not reveal whether an account exists.**
    Different messages or timings for unknown users enable enumeration and targeted attacks.
45. **Exceptions returned to clients do not include stack traces, SQL, or file system paths.**
    Detailed errors belong in logs; responses should carry a generic message and maybe a correlation id.
46. **OAuth/OpenID Connect flows validate `redirect_uri` by exact match, use `state` and PKCE, and validate issuer, audience, lifetime and signature of tokens.**
    Prefix or wildcard redirect matching leaks codes; disabled token validation accepts forged tokens.
47. **Client secrets, signing keys and certificates are not checked into source, not stored in plain settings, and use the minimum scopes.**
    A leaked confidential client secret lets an attacker mint tokens as the application.
48. **Server-side templating and scripting exposed to non-administrators is sandboxed.**
    Letting editors author Liquid or script that can reach services, the `HttpContext` or broad object graphs (through overly wide member access registration) turns content editing into server-side code access.

## Patterns in OrchardCore and .NET

### 1. Relying on `[Admin]` as the only guard

`[Admin]` only marks the request as an admin request; the admin filter then requires `AccessAdminPanel`, which editors, authors and contributors typically have.

Bad:

```csharp
[Admin("Blog/Settings/{action}")]
public sealed class BlogSettingsController : Controller
{
    private readonly ISiteService _siteService;

    public BlogSettingsController(ISiteService siteService) => _siteService = siteService;

    [HttpPost]
    public async Task<IActionResult> Save(BlogSettingsViewModel model)
    {
        var site = await _siteService.LoadSiteSettingsAsync();
        site.Alter<BlogSettings>(s => s.CommentsModeration = model.CommentsModeration);
        await _siteService.UpdateSiteSettingsAsync(site);

        return RedirectToAction(nameof(Index));
    }
}
```

Good:

```csharp
[HttpPost]
public async Task<IActionResult> Save(BlogSettingsViewModel model)
{
    if (!await _authorizationService.AuthorizeAsync(User, BlogPermissions.ManageBlogSettings))
    {
        return Forbid();
    }

    var site = await _siteService.LoadSiteSettingsAsync();
    site.Alter<BlogSettings>(s => s.CommentsModeration = model.CommentsModeration);
    await _siteService.UpdateSiteSettingsAsync(site);

    return RedirectToAction(nameof(Index));
}
```

### 2. Checking a content permission without the content item

Without the resource, owner-based and per-type permissions cannot be evaluated, and the code often checks a permission the user does not need for this item (or one that is too broad). Also note the id comes from the user: it must be loaded first and then authorized.

Bad:

```csharp
[HttpPost]
public async Task<IActionResult> Delete(string contentItemId)
{
    if (!await _authorizationService.AuthorizeAsync(User, CommonPermissions.DeleteOwnContent))
    {
        return Forbid();
    }

    var contentItem = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    await _contentManager.RemoveAsync(contentItem);

    return RedirectToAction(nameof(List));
}
```

Good:

```csharp
[HttpPost]
public async Task<IActionResult> Delete(string contentItemId)
{
    var contentItem = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    if (contentItem == null)
    {
        return NotFound();
    }

    // Resolves to DeleteOwnContent for the owner and DeleteContent otherwise,
    // and to type-specific permissions when they are enabled.
    if (!await _authorizationService.AuthorizeAsync(User, CommonPermissions.DeleteContent, contentItem))
    {
        return Forbid();
    }

    await _contentManager.RemoveAsync(contentItem);

    return RedirectToAction(nameof(List));
}
```

### 3. Settings display driver without a permission check

Site settings drivers are composed into a shared settings screen; each driver must decide on its own whether the current user may see and change its group.

Bad:

```csharp
public sealed class NewsletterSettingsDisplayDriver : SiteDisplayDriver<NewsletterSettings>
{
    protected override string SettingsGroupId => "newsletter";

    public override IDisplayResult Edit(ISite site, NewsletterSettings settings, BuildEditorContext context)
        => Initialize<NewsletterSettingsViewModel>("NewsletterSettings_Edit", m =>
        {
            m.ApiKey = settings.ApiKey;
        }).Location("Content:5").OnGroup(SettingsGroupId);

    public override async Task<IDisplayResult> UpdateAsync(ISite site, NewsletterSettings settings, UpdateEditorContext context)
    {
        var model = new NewsletterSettingsViewModel();
        await context.Updater.TryUpdateModelAsync(model, Prefix);
        settings.ApiKey = model.ApiKey;

        return await EditAsync(site, settings, context);
    }
}
```

Good:

```csharp
public override async Task<IDisplayResult> EditAsync(ISite site, NewsletterSettings settings, BuildEditorContext context)
{
    var user = _httpContextAccessor.HttpContext?.User;
    if (!await _authorizationService.AuthorizeAsync(user, NewsletterPermissions.ManageNewsletterSettings))
    {
        return null;
    }

    return Initialize<NewsletterSettingsViewModel>("NewsletterSettings_Edit", m =>
    {
        // Never echo the stored secret; show only whether one exists.
        m.HasApiKey = !string.IsNullOrEmpty(settings.ProtectedApiKey);
    }).Location("Content:5").OnGroup(SettingsGroupId);
}

public override async Task<IDisplayResult> UpdateAsync(ISite site, NewsletterSettings settings, UpdateEditorContext context)
{
    var user = _httpContextAccessor.HttpContext?.User;
    if (!await _authorizationService.AuthorizeAsync(user, NewsletterPermissions.ManageNewsletterSettings))
    {
        return null;
    }

    var model = new NewsletterSettingsViewModel();
    await context.Updater.TryUpdateModelAsync(model, Prefix);

    if (!string.IsNullOrWhiteSpace(model.ApiKey))
    {
        var protector = _dataProtectionProvider.CreateProtector("Newsletter.ApiKey");
        settings.ProtectedApiKey = protector.Protect(model.ApiKey);
    }

    return await EditAsync(site, settings, context);
}
```

### 4. Anonymous minimal API endpoint without an inner check

OrchardCore API endpoints are often registered with `AllowAnonymous()` and `DisableAntiforgery()` so the API scheme can run; authorization then must happen in the handler.

Bad:

```csharp
builder.MapPost("api/forms/{formId}/submissions/export", async (
        string formId,
        ISession session) =>
    {
        var submissions = await session
            .Query<FormSubmission, FormSubmissionIndex>(x => x.FormId == formId)
            .ListAsync();

        return Results.Json(submissions);
    })
    .AllowAnonymous()
    .DisableAntiforgery();
```

Good:

```csharp
builder.MapPost("api/forms/{formId}/submissions/export", HandleAsync)
    .AllowAnonymous()
    .DisableAntiforgery();

[Authorize(AuthenticationSchemes = OrchardCoreConstants.AuthenticationSchemes.Api)]
private static async Task<IResult> HandleAsync(
    string formId,
    ISession session,
    IAuthorizationService authorizationService,
    HttpContext httpContext)
{
    if (!await authorizationService.AuthorizeAsync(httpContext.User, FormPermissions.ExportSubmissions))
    {
        return httpContext.ChallengeOrForbid(OrchardCoreConstants.AuthenticationSchemes.Api);
    }

    var submissions = await session
        .Query<FormSubmission, FormSubmissionIndex>(x => x.FormId == formId)
        .Take(500)
        .ListAsync();

    return Results.Json(submissions);
}
```

### 5. State change on GET, or anti-forgery disabled on a cookie form

The global `AutoValidateAntiforgeryTokenAttribute` only covers unsafe verbs. A GET that changes state, or a POST with the token switched off, is reachable from another site while the victim is signed in.

Bad:

```csharp
[Admin]
public sealed class CommentModerationController : Controller
{
    [HttpGet]
    public async Task<IActionResult> Approve(string commentId)
    {
        // Triggered by <img src="/Admin/CommentModeration/Approve?commentId=..."> on any page.
        await _commentService.ApproveAsync(commentId);
        return RedirectToAction(nameof(Index));
    }

    [HttpPost, IgnoreAntiforgeryToken]
    public async Task<IActionResult> DeleteAll()
    {
        await _commentService.DeleteAllAsync();
        return RedirectToAction(nameof(Index));
    }
}
```

Good:

```csharp
[Admin]
public sealed class CommentModerationController : Controller
{
    [HttpPost]
    public async Task<IActionResult> Approve(string commentId)
    {
        if (!await _authorizationService.AuthorizeAsync(User, CommentPermissions.ModerateComments))
        {
            return Forbid();
        }

        await _commentService.ApproveAsync(commentId);
        return RedirectToAction(nameof(Index));
    }

    [HttpPost]
    public async Task<IActionResult> DeleteAll()
    {
        if (!await _authorizationService.AuthorizeAsync(User, CommentPermissions.ModerateComments))
        {
            return Forbid();
        }

        await _commentService.DeleteAllAsync();
        return RedirectToAction(nameof(Index));
    }
}
```

### 6. Emitting user HTML raw in Razor or a view model

`Html.Raw`, `HtmlString` and `IHtmlContent` bypass encoding. If the value can be edited by a user who is not trusted to run script, sanitize it before it becomes markup.

Bad:

```csharp
public sealed class CommentDisplayDriver : DisplayDriver<Comment>
{
    public override IDisplayResult Display(Comment comment, BuildDisplayContext context)
        => Initialize<CommentViewModel>("Comment", m =>
        {
            m.Author = comment.Author;
            // Rendered in the view with @Model.Body; HtmlString skips encoding.
            m.Body = new HtmlString(comment.Body);
        }).Location("Detail", "Content:1");
}
```

Good:

```csharp
public sealed class CommentDisplayDriver : DisplayDriver<Comment>
{
    private readonly IHtmlSanitizerService _htmlSanitizerService;

    public CommentDisplayDriver(IHtmlSanitizerService htmlSanitizerService)
        => _htmlSanitizerService = htmlSanitizerService;

    public override IDisplayResult Display(Comment comment, BuildDisplayContext context)
        => Initialize<CommentViewModel>("Comment", m =>
        {
            m.Author = comment.Author; // a plain string, encoded by Razor
            m.Body = new HtmlString(_htmlSanitizerService.Sanitize(comment.Body ?? string.Empty));
        }).Location("Detail", "Content:1");
}
```

### 7. Custom Liquid filter that returns unencoded output

In Liquid the equivalent of `Html.Raw` is the `raw` filter, or a Fluid value created with `StringValue.Create(value, encode: false)`. Template code like `{{ Model.Body | raw }}` is acceptable only for trusted HTML; untrusted HTML should be written `{{ Model.Body | sanitize_html | raw }}`. The same rule applies to filters written in C#.

Bad:

```csharp
public sealed class HighlightFilter : ILiquidFilter
{
    public ValueTask<FluidValue> ProcessAsync(FluidValue input, FilterArguments arguments, LiquidTemplateContext context)
    {
        var term = arguments.At(0).ToStringValue(context);
        var text = input.ToStringValue(context);

        // Both the text and the search term come from the request; encode: false emits them raw.
        var html = text.Replace(term, $"<mark>{term}</mark>", StringComparison.OrdinalIgnoreCase);

        return ValueTask.FromResult(StringValue.Create(html, encode: false));
    }
}
```

Good:

```csharp
public sealed class HighlightFilter : ILiquidFilter
{
    private readonly HtmlEncoder _htmlEncoder;

    public HighlightFilter(HtmlEncoder htmlEncoder) => _htmlEncoder = htmlEncoder;

    public ValueTask<FluidValue> ProcessAsync(FluidValue input, FilterArguments arguments, LiquidTemplateContext context)
    {
        var term = _htmlEncoder.Encode(arguments.At(0).ToStringValue(context));
        var text = _htmlEncoder.Encode(input.ToStringValue(context));

        // Everything user-controlled is encoded before the only markup we add.
        var html = string.IsNullOrEmpty(term)
            ? text
            : text.Replace(term, $"<mark>{term}</mark>", StringComparison.OrdinalIgnoreCase);

        return ValueTask.FromResult(StringValue.Create(html, encode: false));
    }
}
```

### 8. Building markup by string concatenation in C#

Tag helpers, shape helpers and drivers sometimes build small fragments by hand; the fragment then gets wrapped in `HtmlString` and every interpolated value becomes an injection point, including attribute values.

Bad:

```csharp
public static IHtmlContent AuthorLink(this IHtmlHelper html, string displayName, string profileUrl)
    => new HtmlString($"<a href=\"{profileUrl}\" class=\"author\">{displayName}</a>");
```

Good:

```csharp
public static IHtmlContent AuthorLink(this IHtmlHelper html, string displayName, string profileUrl)
{
    var tag = new TagBuilder("a");
    tag.AddCssClass("author");

    // Only allow local or http(s) links; TagBuilder encodes the attribute value.
    if (Uri.TryCreate(profileUrl, UriKind.RelativeOrAbsolute, out var uri)
        && (!uri.IsAbsoluteUri || uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp))
    {
        tag.Attributes["href"] = profileUrl;
    }

    tag.InnerHtml.Append(displayName); // Append encodes; AppendHtml would not.

    return tag;
}
```

### 9. Untrusted data inside a script block

HTML encoding is the wrong encoder for JavaScript. A value like `';alert(1)//` or `</script><script>` breaks out of a string literal.

Bad:

```csharp
public IHtmlContent BuildSearchBootstrap(string searchTerm)
    => new HtmlString($"<script>window.searchConfig = {{ term: '{searchTerm}' }};</script>");
```

Good:

```csharp
public IHtmlContent BuildSearchBootstrap(string searchTerm)
{
    // System.Text.Json escapes <, >, &, ' and " by default, so the value
    // cannot close the string literal or the script element.
    var json = JsonSerializer.Serialize(new { term = searchTerm });

    return new HtmlString($"<script>window.searchConfig = {json};</script>");
}
```

The protection depends on the encoder. Serializer options built with `JavaScriptEncoder.UnsafeRelaxedJsonEscaping` (OrchardCore also exposes `JOptions.UnsafeRelaxedJsonEscaping`) leave `<` and `>` unescaped. They are fine for API responses but unsafe for JSON embedded in an HTML page.

### 10. Raw SQL with concatenated values

Raw SQL is sometimes needed for reports or migrations. Values must be parameters; identifiers must come from a fixed set and be quoted through the dialect.

Bad:

```csharp
public async Task<int> CountByAuthorAsync(string author)
{
    await using var connection = _dbConnectionAccessor.CreateConnection();
    await connection.OpenAsync();

    var table = $"{_store.Configuration.TablePrefix}BlogPostIndex";
    var sql = $"SELECT COUNT(*) FROM {table} WHERE Author = '{author}'";

    return await connection.ExecuteScalarAsync<int>(sql);
}
```

Good:

```csharp
public async Task<int> CountByAuthorAsync(string author)
{
    var dialect = _store.Configuration.SqlDialect;
    var table = dialect.QuoteForTableName(
        $"{_store.Configuration.TablePrefix}BlogPostIndex", _store.Configuration.Schema);
    var column = dialect.QuoteForColumnName("Author");

    await using var connection = _dbConnectionAccessor.CreateConnection();
    await connection.OpenAsync();

    return await connection.ExecuteScalarAsync<int>(
        $"SELECT COUNT(*) FROM {table} WHERE {column} = @author",
        new { author });
}
```

### 11. Sort column or filter field taken from the request

Even with YesSql, a dynamic sort that turns user input into an expression or SQL fragment is an injection or information-disclosure point. Map the input to a fixed set.

Bad:

```csharp
public async Task<IEnumerable<ContentItem>> ListAsync(string sortField, bool descending)
{
    // Sort expression assembled from the request and passed into a string-based SQL fragment.
    var orderBy = $"{sortField} {(descending ? "DESC" : "ASC")}";

    await using var connection = _dbConnectionAccessor.CreateConnection();
    var ids = await connection.QueryAsync<string>(
        $"SELECT ContentItemId FROM {_prefix}ContentItemIndex WHERE Published = 1 ORDER BY {orderBy}");

    return await _contentManager.GetAsync(ids);
}
```

Good:

```csharp
public async Task<IEnumerable<ContentItem>> ListAsync(string sortField, bool descending, int page, int pageSize)
{
    var query = _session.Query<ContentItem, ContentItemIndex>(x => x.Published && x.ContentType == "BlogPost");

    query = (sortField, descending) switch
    {
        ("title", false) => query.OrderBy(x => x.DisplayText),
        ("title", true) => query.OrderByDescending(x => x.DisplayText),
        ("created", false) => query.OrderBy(x => x.CreatedUtc),
        _ => query.OrderByDescending(x => x.CreatedUtc),
    };

    return await query.Skip(page * pageSize).Take(pageSize).ListAsync();
}
```

### 12. Path traversal in file handling

`Path.Combine` returns the second argument unchanged when it is rooted, and keeps `..` segments. `IFileStore.Combine` and `NormalizePath` change slashes but do not remove `..`. Some store implementations guard the physical root, others (cloud blob stores, custom stores) do not, and none of them know about the module's own folder rules.

Bad:

```csharp
[HttpGet]
public async Task<IActionResult> Download(string fileName)
{
    var userFolder = _fileStore.Combine("exports", User.Identity.Name);
    var path = _fileStore.Combine(userFolder, fileName); // "../alice/report.csv" leaves the folder

    var entry = await _fileStore.GetFileInfoAsync(path);
    if (entry == null)
    {
        return NotFound();
    }

    return File(await _fileStore.GetFileStreamAsync(entry), "application/octet-stream", entry.Name);
}
```

Good:

```csharp
[HttpGet]
public async Task<IActionResult> Download(string fileName)
{
    // Accept a bare file name only; reject separators and dot segments outright.
    if (string.IsNullOrWhiteSpace(fileName)
        || fileName != Path.GetFileName(fileName)
        || fileName.Contains("..", StringComparison.Ordinal)
        || fileName.IndexOfAny(['/', '\\']) >= 0)
    {
        return BadRequest();
    }

    var userFolder = _fileStore.Combine("exports", User.FindFirstValue(ClaimTypes.NameIdentifier));
    var entry = await _fileStore.GetFileInfoAsync(_fileStore.Combine(userFolder, fileName));
    if (entry == null)
    {
        return NotFound();
    }

    return File(await _fileStore.GetFileStreamAsync(entry), "application/octet-stream", entry.Name);
}
```

For `System.IO` paths, the equivalent containment check is:

```csharp
var root = Path.GetFullPath(_options.Value.ImportFolder) + Path.DirectorySeparatorChar;
var full = Path.GetFullPath(Path.Combine(root, relativePath));

if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
{
    throw new InvalidOperationException("Path escapes the import folder.");
}
```

### 13. Unrestricted uploads served from the site origin

An uploaded `.svg` or `.html` file served inline from the main domain runs script with the site's cookies. A user-supplied name may also overwrite another file.

Bad:

```csharp
[HttpPost]
public async Task<IActionResult> UploadAttachment(IFormFile file)
{
    var path = _fileStore.Combine("attachments", file.FileName);

    await using var stream = file.OpenReadStream();
    await _fileStore.CreateFileFromStreamAsync(path, stream, overwrite: true);

    return Ok(new { url = "/attachments/" + file.FileName });
}
```

Good:

```csharp
private static readonly HashSet<string> s_allowedExtensions =
    new(StringComparer.OrdinalIgnoreCase) { ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".docx" };

[HttpPost]
public async Task<IActionResult> UploadAttachment(IFormFile file)
{
    if (!await _authorizationService.AuthorizeAsync(User, AttachmentPermissions.UploadAttachments))
    {
        return Forbid();
    }

    var extension = Path.GetExtension(file.FileName);
    if (file.Length == 0 || file.Length > 10 * 1024 * 1024 || !s_allowedExtensions.Contains(extension))
    {
        return BadRequest();
    }

    // Server-chosen name: no traversal, no overwrite of other users' files.
    var path = _fileStore.Combine("attachments", $"{IdGenerator.GenerateId()}{extension.ToLowerInvariant()}");

    await using var stream = file.OpenReadStream();
    await _fileStore.CreateFileFromStreamAsync(path, stream, overwrite: false);

    return Ok(new { path });
}
```

### 14. Open redirect after sign-in or save

`returnUrl` is attacker-controlled. `Redirect` follows absolute URLs; `LocalRedirect` and `Url.IsLocalUrl` reject them and also reject protocol-relative and backslash tricks.

Bad:

```csharp
[HttpPost]
public async Task<IActionResult> Subscribe(SubscribeViewModel model, string returnUrl)
{
    await _subscriptionService.SubscribeAsync(model.Email);

    return Redirect(returnUrl ?? "/");
}
```

Good:

```csharp
[HttpPost]
public async Task<IActionResult> Subscribe(SubscribeViewModel model, string returnUrl)
{
    await _subscriptionService.SubscribeAsync(model.Email);

    if (!string.IsNullOrEmpty(returnUrl) && Url.IsLocalUrl(returnUrl))
    {
        return LocalRedirect(returnUrl);
    }

    return Redirect("~/");
}
```

Checking with `returnUrl.StartsWith("/")` is not enough: `//evil.example` and `/\evil.example` both pass it. Checking `StartsWith("https://mysite")` fails against `https://mysite.evil.example`.

### 15. Polymorphic deserialization of untrusted JSON

Letting the payload name the .NET type to create gives the attacker a choice of constructors and setters to run. Use System.Text.Json with an explicit set of derived types, or map a discriminator to known types yourself.

Bad:

```csharp
public WorkflowImportModel ReadImport(string json)
{
    var settings = new JsonSerializerSettings
    {
        // "$type" in the payload selects any loadable type.
        TypeNameHandling = TypeNameHandling.Auto,
    };

    return JsonConvert.DeserializeObject<WorkflowImportModel>(json, settings);
}
```

Good:

```csharp
[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(EmailStep), "email")]
[JsonDerivedType(typeof(DelayStep), "delay")]
public abstract class ImportStep
{
}

public WorkflowImportModel ReadImport(string json)
{
    // Only the derived types declared above can be created; unknown "kind" values fail.
    return JsonSerializer.Deserialize<WorkflowImportModel>(json, JOptions.Default);
}
```

`BinaryFormatter` and similar formatters must never read data that crosses a trust boundary, including cookies, cache entries an attacker can influence, and uploaded files.

### 16. Secrets stored or exposed in clear

Site settings are stored as a JSON document and are included in deployment exports and visible in editors. Protect them with a purpose-specific protector, keep them out of view models and logs, and prefer configuration or a secret store for deployment-wide keys.

Bad:

```csharp
public async Task SendAsync(string to, string body)
{
    var settings = await _siteService.GetSettingsAsync<SmsGatewaySettings>();

    _logger.LogInformation("Sending SMS using key {ApiKey} to {Number}", settings.ApiKey, to);

    using var request = new HttpRequestMessage(HttpMethod.Post, settings.Endpoint);
    request.Headers.Add("X-Api-Key", settings.ApiKey);
    request.Content = JsonContent.Create(new { to, body });

    await _httpClient.SendAsync(request);
}
```

Good:

```csharp
public async Task SendAsync(string to, string body)
{
    var settings = await _siteService.GetSettingsAsync<SmsGatewaySettings>();
    var protector = _dataProtectionProvider.CreateProtector(SmsGatewaySettings.ProtectorPurpose);

    string apiKey;
    try
    {
        apiKey = protector.Unprotect(settings.ProtectedApiKey);
    }
    catch (CryptographicException)
    {
        _logger.LogError("The SMS gateway key could not be decrypted; re-enter it in settings.");
        return;
    }

    _logger.LogInformation("Sending SMS through the configured gateway.");

    using var request = new HttpRequestMessage(HttpMethod.Post, settings.Endpoint);
    request.Headers.Add("X-Api-Key", apiKey);
    request.Content = JsonContent.Create(new { to, body });

    await _httpClient.SendAsync(request);
}
```

### 17. Weakened OAuth / OpenID Connect token handling

Turning off validation to "make it work" in development often ships. Redirect URIs must match exactly; `state` and PKCE must not be disabled; issuer, audience, lifetime and signature must be validated.

Bad:

```csharp
services.AddAuthentication()
    .AddOpenIdConnect("Partner", options =>
    {
        options.Authority = configuration["Partner:Authority"];
        options.ClientId = "blog-site";
        options.ClientSecret = "s3cr3t-in-source";
        options.RequireHttpsMetadata = false;
        options.UsePkce = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = false,
            ValidateAudience = false,
            ValidateLifetime = false,
        };
    });
```

Good:

```csharp
services.AddAuthentication()
    .AddOpenIdConnect("Partner", options =>
    {
        options.Authority = configuration["Partner:Authority"];
        options.ClientId = configuration["Partner:ClientId"];
        options.ClientSecret = configuration["Partner:ClientSecret"]; // from a secret store
        options.ResponseType = OpenIdConnectResponseType.Code;
        options.UsePkce = true;
        options.RequireHttpsMetadata = true;
        options.Scope.Clear();
        options.Scope.Add("openid");
        options.Scope.Add("profile");
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidAudience = configuration["Partner:ClientId"],
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
        };
    });
```

On the server side of a flow, a redirect URI check of the form `requested.StartsWith(registered)` is a finding: `https://app.example/callback.evil.example` or `https://app.example/callback/../open-redirect` passes it. Compare with `string.Equals(requested, registered, StringComparison.Ordinal)` against the registered set.

### 18. Mass assignment into an entity

Binding directly into a persistent object lets a crafted form post set fields the screen never offered.

Bad:

```csharp
[HttpPost]
public async Task<IActionResult> EditProfile()
{
    var user = await _userManager.GetUserAsync(User) as User;

    // Binds every public property: IsEnabled, RoleNames, EmailConfirmed, ...
    await TryUpdateModelAsync(user);
    await _userManager.UpdateAsync(user);

    return RedirectToAction(nameof(Profile));
}
```

Good:

```csharp
[HttpPost]
public async Task<IActionResult> EditProfile(EditProfileViewModel model)
{
    if (!ModelState.IsValid)
    {
        return View(model);
    }

    var user = await _userManager.GetUserAsync(User) as User;
    if (user == null)
    {
        return Forbid();
    }

    user.Properties["DisplayName"] = model.DisplayName;
    await _userManager.UpdateAsync(user);

    return RedirectToAction(nameof(Profile));
}
```

Inside drivers the same rule applies: call `context.Updater.TryUpdateModelAsync(viewModel, Prefix)` with a view model, then copy the allowed fields to the part.

### 19. Server-side request forgery from a user-supplied URL

Workflow activities, "import from URL" features and webhook senders fetch whatever the user typed, including cloud metadata endpoints and internal admin ports.

Bad:

```csharp
public async Task<string> FetchPreviewAsync(string url)
{
    using var response = await _httpClient.GetAsync(url);
    return await response.Content.ReadAsStringAsync();
}
```

Good:

```csharp
public async Task<string> FetchPreviewAsync(string url, CancellationToken cancellationToken)
{
    if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
    {
        throw new ArgumentException("Only absolute HTTPS URLs are allowed.", nameof(url));
    }

    var addresses = await Dns.GetHostAddressesAsync(uri.DnsSafeHost, cancellationToken);
    if (addresses.Length == 0 || addresses.Any(a => IPAddress.IsLoopback(a) || IsPrivateOrLinkLocal(a)))
    {
        throw new ArgumentException("The target address is not allowed.", nameof(url));
    }

    // The named client is configured with AllowAutoRedirect = false and a short timeout,
    // so a redirect cannot bounce the request to an internal address.
    var client = _httpClientFactory.CreateClient("LinkPreview");
    using var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancellationToken);

    return await response.Content.ReadAsStringAsync(cancellationToken);
}
```

### 20. Predictable tokens and non-constant-time comparison

Unsubscribe links, email confirmation codes, webhook signatures and API keys are secrets. They need a cryptographic generator, and comparison must not short-circuit on the first different byte.

Bad:

```csharp
public string CreateUnsubscribeToken() => new Random().Next(100000, 999999).ToString();

public bool IsValidSignature(string payload, string signature, string secret)
{
    using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
    var expected = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(payload)));

    return expected == signature;
}
```

Good:

```csharp
public string CreateUnsubscribeToken()
    => WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));

public bool IsValidSignature(string payload, string signature, string secret)
{
    var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(payload));

    byte[] actual;
    try
    {
        actual = Convert.FromHexString(signature ?? string.Empty);
    }
    catch (FormatException)
    {
        return false;
    }

    return CryptographicOperations.FixedTimeEquals(expected, actual);
}
```

## Not a problem

Report none of the following unless something else about the code changes the picture.

- **Missing `[ValidateAntiForgeryToken]` on a POST action.** OrchardCore registers `AutoValidateAntiforgeryTokenAttribute` globally, so unsafe verbs are validated without an attribute. Only `[IgnoreAntiforgeryToken]`, `DisableAntiforgery()` or a state-changing GET is a concern.
- **`[IgnoreAntiforgeryToken]` or `DisableAntiforgery()` on bearer-token API endpoints and protocol endpoints** (token, authorize, logout callbacks, webhooks verified by signature). Browsers do not attach bearer tokens automatically, so CSRF does not apply. It becomes a finding only if the same endpoint also accepts the site cookie.
- **`AllowAnonymous()` on a minimal API endpoint that authorizes inside the handler.** This is the normal OrchardCore idiom; the handler's `AuthorizeAsync` call is the real check. Verify it exists, then move on.
- **Returning `Forbid()`, `NotFound()` or `Unauthorized()` in different places.** Choosing `NotFound` to avoid confirming existence is a design choice, not a bug.
- **Using `Html.Raw` or Liquid `raw` on values that are already safe:** output of `IHtmlSanitizerService.Sanitize`, output of the `sanitize_html` filter, shapes and `IHtmlContent` produced by the display engine, localized strings with encoded arguments (`H["..."]`), output of tag helpers, or markup built entirely from constants.
- **`raw` applied to the HTML body of a part whose rendering pipeline already sanitizes.** Some parts store the authored source unchanged and sanitize at render time; storing unsanitized HTML in the database is therefore not itself a vulnerability. Look at what is sent to the browser, not what is stored.
- **Administrators being able to inject script.** Users holding permissions that already allow arbitrary templates, unsanitized HTML, scripts, recipes or feature management are trusted at that level. "An admin can put `<script>` in a Liquid template" is the product working as designed. A real finding needs a lower-privileged actor.
- **Disabling the sanitizer for a part through a type setting.** This is a deliberate administrator choice. It becomes a finding only if a lower role can change the setting or if the default is unsafe.
- **YesSql predicates that look like string comparisons**, such as `Query<ContentItem, ContentItemIndex>(x => x.ContentType == contentType)` or `x.DisplayText.Contains(term)`. These are expression trees translated with parameters, not concatenated SQL.
- **SQL text that contains interpolation of constants or dialect-quoted identifiers** (table prefix, `QuoteForTableName`, `QuoteForColumnName`) while every value is a parameter. Interpolation is a problem only when the interpolated part is influenced by input.
- **Migrations and index providers using raw SQL** with fixed text. They run at setup or upgrade with no user input.
- **`IFileStore` calls on paths built only from server-generated identifiers** (`IdGenerator.GenerateId()`, a content item id loaded from the database, a fixed folder name). Traversal needs an attacker-controlled segment.
- **Paths with `..` passed to the local file system store when the only goal is staying inside the store root.** The file system store resolves the full path and refuses anything outside its root. Still report it when the code relies on a sub-folder rule (per-user or restricted folders) that `..` can escape inside the root, or when the store may be a cloud or custom implementation.
- **`LocalRedirect`, `Url.IsLocalUrl` checks, and OrchardCore's `this.LocalRedirect(returnUrl, true)` extension.** These are the correct fixes. `Redirect` to a URL built by `Url.Action`, `Url.RouteUrl` or a constant is also fine.
- **`HttpClient` calls to URLs from configuration or settings that only administrators can edit.** That is configured trust, not SSRF. It becomes SSRF when an editor-level or anonymous user supplies the URL.
- **System.Text.Json deserialization into concrete types or declared polymorphic hierarchies**, including `JConvert`, `JObject.Parse` and OrchardCore's document serializer options. These do not create types named in the payload.
- **Recipes, deployment plans and import steps that create arbitrary content, settings or features.** Running them already requires high-privilege permissions; the power is intended. Check the permission on the import entry point, not the steps.
- **`Guid.NewGuid()` or `IdGenerator.GenerateId()` used as an identifier**, not as a secret. Guessable ids are fine as long as every access is authorized. They become a problem only when the id itself is the access control (a "secret link" without a check).
- **`Random` or `Random.Shared` used for non-security purposes**: shuffling, sampling, jitter, placeholder names.
- **Logging user names, content item ids, route values or permission names.** That is normal diagnostic data. Passwords, tokens, keys, full request bodies with credentials, and sensitive personal data are what not to log.
- **Settings drivers that return `null` from `EditAsync`/`UpdateAsync` when the user lacks permission.** That is the idiom for hiding a group; it is not a broken editor.
- **A permission check placed in a filter, a base controller, a shared service or an `IAuthorizationHandler`** rather than in the action body. Follow the call before reporting the check as missing.
- **Content handlers and drivers that do not check permissions themselves** when the only route to them goes through a controller or API that already authorized the operation on that item. Report only when a separate entry point (GraphQL, an anonymous endpoint, a background job acting on user input) reaches them without a check.
- **Show-or-hide checks in views** (`@if (await AuthorizationService.AuthorizeAsync(User, ...))`) used to hide buttons. Not a vulnerability as long as the server action behind the button also checks. If it does not, the finding is on the action, not the view.
- **Detailed errors in the developer exception page or behind `IsDevelopment()`.** Production behaviour is what counts.
- **Cookie or HSTS settings that come from the host defaults** without explicit configuration in the module. Modules normally inherit the site's settings; report only an explicit downgrade (for example `SecurePolicy = CookieSecurePolicy.None` or `HttpOnly = false` on an authentication cookie).

## Severity

Judge severity from who can trigger the problem and what they get, not from how bad the code looks. State the attacker role and the impact in every finding.

**Critical.** An anonymous or low-privileged user can take over the application or every account, run code on the server, or read or change data across the whole site without interaction from anyone else. Examples: SQL injection reachable without a strong permission; deserialization of attacker-chosen types; upload or archive extraction that writes executable or configuration files; a write endpoint with no authorization at all that changes users, roles, permissions or settings; disabled token signature validation on an authentication handler; a forged or leaked signing key or client secret that lets anyone mint valid tokens; privilege escalation from a default role to administrator.

**High.** A realistic attacker gets a large gain with a precondition such as an ordinary account or one victim click. Examples: stored XSS that a contributor or anonymous visitor can plant and an administrator views (admin session theft); IDOR or a missing owner check that lets a user read or edit other users' private content or personal data; path traversal that reads arbitrary files within the site's storage or across user folders; CSRF on an admin action that changes permissions, users or security settings; SSRF reachable by a non-administrator that can hit internal services or cloud metadata; secrets returned to the browser or written to logs; open redirect inside a sign-in or OAuth flow that leaks codes or tokens; `redirect_uri` prefix matching.

**Medium.** Real but limited impact, or a strong precondition. Examples: reflected XSS needing a crafted link; stored XSS that only a role close to administrator can plant; a check with the wrong permission that lets a role do somewhat more than intended (for example publish where only edit was granted); CSRF on a non-security state change; an open redirect outside authentication flows; user enumeration through login or reset messages; secrets stored unencrypted in site settings but not otherwise exposed; ReDoS on an endpoint that requires sign-in; missing `nosniff` or `attachment` on user uploads with an extension allow list already in place.

**Low.** Defence in depth, hardening, or issues that need an already highly privileged attacker or an unlikely configuration. Examples: verbose error messages that leak a path or type name; non-constant-time comparison of a high-entropy token; `System.Random` for a low-value token with rate limiting in place; missing timeout on a regex over trusted data; a CORS policy that is broader than needed but does not allow credentials; administrator-only SSRF; overly broad scopes requested from an external provider.

Raise a level when the flaw is reachable anonymously, affects all users, is wormable (stored XSS that spreads through content), or chains with another finding into a higher impact. Lower a level when exploitation requires a permission that already grants similar power, when only the attacker's own data is affected, or when another control in the request path (a global filter, a store root guard, a sanitizer later in the pipeline) clearly blocks it. If you cannot name a concrete attacker and a concrete gain, it is a hardening note, not a vulnerability.

# Reference: Performance

## Scope

This reference covers code that makes an OrchardCore site slower, heavier or less scalable than it needs to be: more database round trips than the work requires, more rows or documents loaded than are used, cache misses that could be hits, threads blocked on I/O, memory allocated per request without need, rendering work repeated for every request, and background work that grows without bound. The question to ask of every finding is "what does this cost, how often, and how does the cost grow with data volume or traffic?"

What belongs here:

- YesSql data access: N+1 loops, unbounded `ListAsync()`, paging done in memory, missing or unusable indexes, filtering in C# after loading documents, count calls that load whole documents, query shapes that defeat an index.
- Content loading: `IContentManager.GetAsync` in loops instead of the batch overload, loading full content items when an index row would answer the question, repeated loading of the same item in one request, `VersionOptions` that force extra work.
- Caching: missing caches on hot read paths, caches without invalidation (`ISignal`, change tokens, tags), caches that never hit because the key is too specific, cache stampedes, unbounded memory caches, wrong choice between `IMemoryCache`, `IDistributedCache` and the document cache, shape caching (`ShapeResult.Cache`, the Liquid `cache` block) that is missing, mis-keyed or never invalidated.
- Async hygiene as it affects throughput: synchronous file or network APIs on the request thread, `Task.Run` used to fake asynchrony, and `.Result`, `.Wait()`, `GetAwaiter().GetResult()` on I/O only where the effect is added latency on a cold path.
- CPU and allocation cost in hot paths: LINQ in tight loops, repeated `ToList()`, string concatenation in loops, regex construction per call, reflection per call, large object heap churn, serializing the same object more than once.
- Display and rendering cost: drivers doing expensive work for shapes that are never displayed, missing `RenderWhen`/lazy shape initialization, recursion in shapes, per-item database access from Liquid filters or Razor views, large shape trees.
- Background tasks and long operations: unbounded batches, a single transaction or session holding thousands of tracked documents, missing `FlushAsync`/`SaveChangesAsync` batching, tight schedules, tasks that scan the whole store on every run.

What belongs to other areas (report it there, not here, to avoid duplicates):

- Deadlocks, races, `async void`, unawaited tasks that lose exceptions, lock misuse and thread-safety of shared state: **concurrency**. Blocking on tasks (`.Result`, `.Wait()`, `GetAwaiter().GetResult()`) that can starve the thread pool under load, deadlock or lose exceptions is reported under concurrency; it is reported here only when it merely adds latency to a cold path.
- Cache keys that omit the tenant, singletons capturing tenant state, static caches shared by every tenant: **tenancy**. A cache that leaks data from one tenant to another is a tenancy defect even if it also has a performance angle.
- Missing authorization, unbounded user input used as a denial-of-service vector through unsafe parsing, raw SQL injection: **security**. A page size taken from the query string without an upper bound sits on the border: report it here if the effect is cost (a user can request 100,000 rows), in security only if there is an injection or authorization angle.
- Duplicated code, dead code, poor naming, oversized classes: **quality**, even when the duplicate also does redundant work. If the duplication causes a measurable second round trip, report the round trip here.

When one defect has two faces, pick the area whose fix it needs. A loop of `GetAsync` calls is a performance finding; the same loop inside a singleton that caches results without a tenant key is a tenancy finding.

## How to analyse

Work from the outside in. Performance defects matter in proportion to how often the code runs and how much data it touches, so find the hot paths before reading the details.

1. **Map the entry points.** List controllers and actions, display drivers (`DisplayDriver<T>`, `ContentPartDisplayDriver<T>`, `ContentFieldDisplayDriver<T>`), content handlers (`ContentPartHandler<T>`, `ContentHandlerBase`), Liquid filters and tags (`ILiquidFilter`), view components, tag helpers, middleware, GraphQL resolvers, API endpoints, background tasks (`IBackgroundTask`), workflow activities, recipe steps, index providers (`IndexProvider<T>`) and navigation providers (`INavigationProvider`). Note which ones run on every request (middleware, filters, navigation, layout shapes, front-end drivers), which run per item in a collection (summary display, list item drivers, handlers fired on load), and which run rarely (admin edit, recipes, migrations, setup).

2. **Rank by frequency times cost.** A query in middleware or in a driver for a `Summary` display type runs many times per page. A query in a migration runs once. An admin action used by one editor per day can afford what a front-end page cannot. Spend most effort on front-end paths, per-item code, and anything triggered by content events (handlers run for every content item that is loaded, published or indexed).

3. **Follow every data access.** For each `ISession` call, record: the document type and index (`Query<T, TIndex>`, `QueryIndex<TIndex>`), the predicate, whether ordering and paging (`OrderBy`, `Skip`, `Take`) happen in SQL, and what terminal call is used (`ListAsync`, `FirstOrDefaultAsync`, `CountAsync`). For each `IContentManager` call, record whether it is single (`GetAsync(id)`) or batched (`GetAsync(ids)`), and whether it sits inside a loop, a per-item driver or a Liquid filter called per item. Then check the index definition (`MapIndex`, `ReduceIndex`, columns and SQL indexes created in the migration with `CreateMapIndexTableAsync` and `AlterIndexTableAsync(... CreateIndex(...))`) to see whether the predicate can use it.

4. **Count round trips per request.** Mentally execute a typical request with realistic data (a page that shows 20 items, each with a few related items and a user). If the number of database calls scales with the number of items on the page, it is an N+1. If the number of rows loaded scales with the total size of the store rather than the page size, it is unbounded loading. Note that OrchardCore loads a content item's whole JSON document; loading one item is not cheap when items are large.

5. **Check caches end to end.** For every cache: what is the key, what is the value, how big can it get, when does it expire, what invalidates it (`ISignal.GetToken` plus `SignalTokenAsync` or `DeferredSignalToken`, `ITagCache.RemoveTagAsync`, document identifier changes in `IDocumentManager<T>`), and does the write path actually trigger that invalidation? A cache with no invalidation serves stale data (correctness); a cache with a key that includes a per-request value never hits (pure cost); a cache that stores huge objects per key exhausts memory. Also check for the opposite: hot repeated work with no cache at all.

6. **Check async all the way down.** Search for `.Result`, `.Wait(`, `GetAwaiter().GetResult()`, `Task.Run(`, `Thread.Sleep`, `File.ReadAllText`, `WebClient`, synchronous `Stream.Read`, `HttpClient.Send` and synchronous `ISession` usage. Each blocked request thread reduces the server's capacity under load.

7. **Look at loops and allocations on hot paths.** In code that runs per request or per item, look for LINQ chains enumerated more than once, `ToList()` inside loops, `Contains` on a `List` inside a loop (quadratic), string concatenation in loops, `new Regex(...)` per call, `JsonSerializer.Serialize` round trips to clone objects, reflection (`GetType().GetProperties()`) per call, and boxing in generic code.

8. **Look at rendering.** For drivers, check whether expensive work happens in the driver body (runs whenever the driver is invoked) or inside the `Initialize<TModel>(..., model => ...)` callback (runs only when the shape is actually built). Check placement: a driver that reads from the database for a shape placed as `-` (hidden) for that display type still pays the cost if the query is outside the lazy callback. Check whether expensive, rarely changing fragments use shape caching with proper contexts and tags.

9. **Look at background and bulk work.** For background tasks and bulk admin actions: is the work batched, does it flush periodically, does it bound the number of documents tracked by one session, does it honour the `CancellationToken`, and does it re-scan data that has not changed? Is the schedule reasonable for the work done?

10. **Decide impact with numbers.** Before reporting, estimate: how many times per request, how many rows, what growth curve. "One extra query per page" is low. "One query per item on the home page, with no upper bound" is high. Write the estimate into the finding.

When reading unfamiliar OrchardCore code, start with `Startup.cs` to see which services and drivers a module registers and with what lifetime, then the migrations to see the index tables and their SQL indexes, then the drivers and handlers, then controllers.

## Checklist

Data access with YesSql

1. **Database call inside a loop over a result set.** A `Query`, `GetAsync` or `FirstOrDefaultAsync` per element turns one page into N+1 round trips; collect ids and load once with `IsIn` or the batch overload.
2. **`ListAsync()` without `Take` on a query whose result grows with the store.** Every row is read, materialized and deserialized; the cost grows with data volume, not with what the page shows.
3. **Paging done after loading.** `(await query.ListAsync()).Skip(n).Take(m)` loads everything and discards most of it; `Skip`/`Take` must be applied to the `IQuery` before `ListAsync`.
4. **Filtering in C# after loading documents.** `ListAsync()` followed by `.Where(...)` on a property that exists in an index moves filtering from SQL to memory and loads rows that are thrown away.
5. **Predicate not expressible against the index.** Filtering on document properties that are not mapped into an index column forces loading every document of the type; add the column to a `MapIndex` or use an existing index.
6. **Index column without a SQL index.** A predicate or `OrderBy` on a column that has no `CreateIndex` in the migration causes table scans once the table grows; check the migration for a matching composite index.
7. **Function or transformation on an indexed column in the predicate.** Calling `ToLower()`, `Contains` (translates to `LIKE '%x%'`) or concatenation on an indexed column defeats the index; store a normalized value in the index instead.
8. **Counting by loading.** `(await query.ListAsync()).Count()` loads all documents just to count them; use `CountAsync()`, and consider capping total counts on very large tables (`PagerOptions.MaxPagedCount`).
9. **Existence check by loading.** Loading a document or a list only to test `!= null` or `.Any()`; a `CountAsync()` or `QueryIndex` with `Take(1)` reads far less.
10. **Loading full documents when index data suffices.** If only ids, titles or dates are needed, `QueryIndex<TIndex>()` returns index rows without deserializing the JSON documents.
11. **Several round trips for data one query can return.** Two or three sequential calls on the same index with slightly different predicates where one query with an `IsIn` or a combined predicate would do.
12. **Unbounded `IsIn` id sets.** Passing thousands of ids to `IsIn` builds a huge parameter list that some databases reject or plan badly; batch the ids in chunks of a few hundred.
13. **Query in an index provider or a content handler that runs on every save or load.** Handlers and index providers run for every item touched; a query there multiplies with bulk operations, imports and recipes.

Content loading

14. **`IContentManager.GetAsync(id)` in a loop.** Use `GetAsync(IEnumerable<string> ids, VersionOptions)` once; it issues one query instead of one per id.
15. **Same content item loaded several times in one request.** Different drivers or filters each calling `GetAsync` for the same id; for `VersionOptions.Published` the content manager returns an item already loaded in the scope without a query, and loading handlers do not run twice for the same version, but `Latest`, `Draft` and direct `ISession` queries still issue a query per call.
16. **`VersionOptions.Latest` or `DraftRequired` used on front-end read paths.** These can create or load drafts and do more work than `Published`; front-end reads should normally use published content.
17. **Loading content items to read one part property that is mapped in an index.** For example, reading the owner or modified date from `ContentItemIndex` is far cheaper than loading each document.
18. **`ListAsync(_contentManager)` vs plain `ListAsync()` choice.** The content manager overload runs loading handlers for every item; necessary when parts are rendered, wasted when only ids or index data are used.
19. **Content definition lookups in loops.** `IContentDefinitionManager.GetTypeDefinitionAsync` is cached, but calling `ListTypeDefinitionsAsync` and searching it per item, or rebuilding derived data from definitions per request, repeats work that can be computed once.

Caching

20. **Hot, rarely changing data recomputed per request.** Navigation trees, settings-derived structures, lookups over all items of a small type: compute once, cache, invalidate on change.
21. **Cache without invalidation.** An `IMemoryCache` entry built from database data with no change token and no expiry serves stale values until restart; attach `_signal.GetToken(key)` and signal it on write.
22. **Invalidation signal never sent.** The read path attaches `GetToken("x")` but the write path never calls `SignalTokenAsync("x")` or `DeferredSignalToken("x")`, or signals a different key.
23. **Cache key too specific to ever hit.** Keys that include a timestamp, a GUID per request, the full query string, or the user id when the data is not user-specific give a 0% hit rate while still using memory.
24. **Unbounded memory cache growth.** Keys built from user input (search terms, slugs, page numbers) without size limits or expiry let an anonymous client fill memory; set `SlidingExpiration`/`AbsoluteExpirationRelativeToNow` and a `Size` when the cache has a size limit.
25. **Cache stampede on expiry.** Many concurrent requests miss at the same time and all rebuild an expensive value; for very expensive values use a lock or `Lazy<Task<T>>` pattern, or refresh ahead of expiry. The concurrency reference also lists stampedes; report one finding, under concurrency when the concurrent factories have side effects, here when the only effect is load.
26. **Distributed cache used for per-request micro data or without serialization budget.** `IDistributedCache` is a network call plus serialization; caching a tiny value that is cheap to compute in it is slower than not caching. Conversely, large values in it cost bandwidth on every hit.
27. **Mutable objects returned from a shared cache.** Callers modifying a cached object corrupt it for everyone and force defensive copying; cache immutable data or the document manager's immutable instance (`GetOrCreateImmutableAsync`).
28. **Expensive shape without shape caching.** A widget or menu that runs several database calls on every page view and changes rarely is a candidate for `.Cache("id", c => c.AddTag(...).WithExpiryAfter(...))` or the Liquid `cache` block.
29. **Shape cache with wrong or missing contexts.** A cached shape that varies by user, culture, route or query string but does not declare `AddContext("user")`, `"culture"`, `"route"` or `"query"` either never hits (too many contexts) or serves the wrong variant (too few).
30. **Shape cache without a tag on content-dependent output.** Cached output depending on content items should be tagged (for example with the content item id) so that publishing evicts it; otherwise it relies only on expiry.

Async and blocking

31. **`.Result`, `.Wait()`, `GetAwaiter().GetResult()` on I/O in request code.** Each one blocks a thread-pool thread for the full I/O duration and causes starvation under load; when starvation is plausible, report it once under concurrency (see Scope).
32. **Synchronous I/O APIs on request paths.** `File.ReadAllText`, `Stream.Read`, synchronous `HttpClient.Send`, `XmlDocument.Load(path)` block threads; use the async variants.
33. **`Task.Run` wrapping synchronous work inside a request.** It moves the blocking to another pool thread and adds scheduling overhead; it does not make the request faster.
34. **Sequential awaits of independent I/O.** Awaiting several independent HTTP calls one after another when they could run concurrently with `Task.WhenAll`; note this does not apply to `ISession` calls, which must stay sequential on one session.
35. **New `HttpClient` per call.** Creating and disposing `HttpClient` per request exhausts sockets and repeats DNS and TLS work; use `IHttpClientFactory` or a typed client.

CPU and allocations

36. **LINQ enumerated multiple times.** A deferred `IEnumerable` with a costly projection iterated by `Count()`, then `Any()`, then `foreach` runs the pipeline three times; materialize once when reused.
37. **Quadratic lookups.** `list.Contains(x)` or `list.FirstOrDefault(y => y.Id == x)` inside a loop over another list; build a `HashSet` or `Dictionary` once.
38. **`Regex` constructed per call or per item.** Construction and parsing cost add up; use a `static readonly` instance or the `[GeneratedRegex]` source generator.
39. **String concatenation in loops.** Building HTML, CSV or keys with `+=` in a loop is quadratic in allocations; use `StringBuilder`, `string.Join`, or write to a `TextWriter`.
40. **Serialization round trips used for cloning or conversion.** `JObject.FromObject(x).ToObject<T>()` or serialize/deserialize to copy data per request costs CPU and allocations; access the typed part directly (`contentItem.As<TPart>()`).
41. **Reflection per call on hot paths.** `GetProperties`, `Activator.CreateInstance` or attribute lookups per request; cache the reflection results in a static or singleton dictionary.
42. **Large buffers and `MemoryStream` copies.** Reading whole uploads or files into a `byte[]` or `MemoryStream` before processing allocates on the large object heap; stream where possible.

Display, rendering and background work

43. **Expensive work outside the lazy `Initialize` callback in a driver.** Code in the `Display` method body runs even when placement hides the shape; move database calls into the initialize lambda or guard with `RenderWhen`.
44. **Database access from Liquid filters or Razor views used inside loops.** A filter like a "load by id" filter called per item in a `for` loop is an N+1 hidden in a template; preload the data in the driver or use a batch-capable filter that accepts arrays.
45. **Driver registered for all display types doing work for each.** A part driver that loads related data for `Summary`, `SummaryAdmin` and `Detail` alike when only `Detail` shows it.
46. **Background task scanning the whole store each run.** No watermark, no index on the scheduling column, or a schedule of every minute for work that needs a daily run.
47. **One session tracking thousands of documents.** Bulk loops that `Save` or `Delete` thousands of items without periodic `FlushAsync` or batch commit grow memory and the final transaction; flush or commit in batches.
48. **Background work ignoring `CancellationToken`.** Long loops that never check the token keep running during shutdown or tenant release, delaying restarts and holding resources.

## Patterns in OrchardCore and .NET

### 1. N+1 loading of content items

Bad: one round trip per related id.

```csharp
public async Task<IEnumerable<ContentItem>> GetRelatedPostsAsync(BlogPostPart part)
{
    var result = new List<ContentItem>();
    foreach (var id in part.RelatedPostIds)
    {
        var item = await _contentManager.GetAsync(id);
        if (item != null)
        {
            result.Add(item);
        }
    }

    return result;
}
```

Good: the batch overload issues one query and preserves the published version semantics.

```csharp
public async Task<IEnumerable<ContentItem>> GetRelatedPostsAsync(BlogPostPart part)
{
    if (part.RelatedPostIds is not { Length: > 0 })
    {
        return [];
    }

    return await _contentManager.GetAsync(part.RelatedPostIds, VersionOptions.Published);
}
```

The default content manager returns the batch in the order of the input ids and silently omits ids that are not found; code that reorders the result by hand is redundant, not wrong.

### 2. Unbounded `ListAsync` and paging in memory

Bad: loads every published post to show ten.

```csharp
public async Task<IActionResult> Index(int page = 1)
{
    var posts = await _session
        .Query<ContentItem, ContentItemIndex>(x => x.ContentType == "BlogPost" && x.Published)
        .ListAsync();

    var model = posts
        .OrderByDescending(x => x.PublishedUtc)
        .Skip((page - 1) * 10)
        .Take(10)
        .ToList();

    return View(model);
}
```

Good: ordering and paging run in SQL; the page size is bounded.

```csharp
public async Task<IActionResult> Index(PagerParameters pagerParameters)
{
    var pager = new Pager(pagerParameters, _pagerOptions.Value);

    var query = _session
        .Query<ContentItem, ContentItemIndex>(x => x.ContentType == "BlogPost" && x.Published)
        .OrderByDescending(x => x.PublishedUtc);

    var items = await query
        .Skip(pager.GetStartIndex())
        .Take(pager.PageSize)
        .ListAsync(_contentManager);

    return View(items);
}
```

`Pager` clamps the page size to the configured maximum, so a client cannot request an arbitrary number of rows.

### 3. Filtering in memory on data that an index holds

Bad: loads all users, then filters by a property that is already an index column.

```csharp
var users = await _session.Query<User, UserIndex>().ListAsync();
var disabled = users.Where(u => !u.IsEnabled).ToList();
```

Good: the predicate runs in the database against `UserIndex`.

```csharp
var disabled = await _session
    .Query<User, UserIndex>(u => !u.IsEnabled)
    .OrderBy(u => u.NormalizedUserName)
    .Take(100)
    .ListAsync();
```

When the property you need is not in any index, the fix is to add it to a `MapIndex` (and its migration with a SQL index), not to filter in memory.

### 4. Counting and existence checks

Bad: materializes documents just to count or test.

```csharp
var submissions = await _session
    .Query<ContentItem, ContentItemIndex>(x => x.ContentType == "FormSubmission" && x.Published)
    .ListAsync();

var total = submissions.Count();
var hasAny = submissions.Any();
```

Good: `CountAsync` reads one scalar; an existence check reads at most one index row.

```csharp
var total = await _session
    .QueryIndex<ContentItemIndex>(x => x.ContentType == "FormSubmission" && x.Published)
    .CountAsync();

var hasAny = total > 0;
```

On very large tables even `COUNT(*)` can be slow; OrchardCore admin screens let the site cap the total with `MaxPagedCount` instead of counting.

### 5. Index rows instead of full documents

Bad: deserializes whole content items to build a dropdown of ids and titles.

```csharp
var items = await _session
    .Query<ContentItem, ContentItemIndex>(x => x.ContentType == "Category" && x.Published)
    .ListAsync();

var options = items.Select(x => new SelectListItem(x.DisplayText, x.ContentItemId)).ToList();
```

Good: `QueryIndex` returns index rows only; `ContentItemIndex` already carries `DisplayText` and `ContentItemId`.

```csharp
var rows = await _session
    .QueryIndex<ContentItemIndex>(x => x.ContentType == "Category" && x.Published)
    .OrderBy(x => x.DisplayText)
    .Take(500)
    .ListAsync();

var options = rows.Select(x => new SelectListItem(x.DisplayText, x.ContentItemId)).ToList();
```

Use full documents only when parts or fields are needed, or when loading handlers must run.

### 6. Index design: queryable column with a matching SQL index

Bad: the index maps a column, but the migration never creates a SQL index, and the code filters on it with a transformation.

```csharp
await SchemaBuilder.CreateMapIndexTableAsync<EventIndex>(table => table
    .Column<string>("ContentItemId", c => c.WithLength(26))
    .Column<string>("City", c => c.WithLength(255))
    .Column<DateTime>("StartUtc"));

// later
var events = await _session
    .Query<ContentItem, EventIndex>(x => x.City.ToLower() == city.ToLower())
    .ListAsync();
```

Good: a normalized column, a composite SQL index matching predicate plus sort, and paging.

```csharp
await SchemaBuilder.CreateMapIndexTableAsync<EventIndex>(table => table
    .Column<string>("ContentItemId", c => c.WithLength(26))
    .Column<string>("NormalizedCity", c => c.WithLength(255))
    .Column<DateTime>("StartUtc"));

await SchemaBuilder.AlterIndexTableAsync<EventIndex>(table => table
    .CreateIndex("IDX_EventIndex_City_Start", "NormalizedCity", "StartUtc"));

// later
var normalized = city.ToUpperInvariant();
var events = await _session
    .Query<ContentItem, EventIndex>(x => x.NormalizedCity == normalized && x.StartUtc >= now)
    .OrderBy(x => x.StartUtc)
    .Take(20)
    .ListAsync();
```

Remember that in multi-column indexes on map index tables, `DocumentId` is often added as the first column in OrchardCore's own migrations so that joins to the document table are cheap; follow the conventions already used in the module.

### 7. Batched `IsIn` for large id sets

Bad: one query with an unbounded parameter list built from user selection or a large collection.

```csharp
var items = await _session
    .Query<ContentItem, ContentItemIndex>(x => x.ContentItemId.IsIn(allIds) && x.Latest)
    .ListAsync();
```

Good: chunk the ids; each query stays within database parameter limits and keeps a predictable plan.

```csharp
var results = new List<ContentItem>(allIds.Count);

foreach (var chunk in allIds.Chunk(500))
{
    var batch = await _session
        .Query<ContentItem, ContentItemIndex>(x => x.ContentItemId.IsIn(chunk) && x.Latest)
        .ListAsync(cancellationToken);

    results.AddRange(batch);
}
```

For a handful of ids (a page of selections), a single `IsIn` is fine; chunking is for sets whose size is not bounded by the UI.

### 8. Memory cache with signal-based invalidation

Bad: rebuilt on every request, or cached forever with no invalidation.

```csharp
public async Task<IReadOnlyList<CategoryEntry>> GetCategoriesAsync()
{
    var rows = await _session
        .QueryIndex<ContentItemIndex>(x => x.ContentType == "Category" && x.Published)
        .ListAsync();

    return rows.Select(r => new CategoryEntry(r.ContentItemId, r.DisplayText)).ToList();
}
```

Good: cached, invalidated by a signal raised by a content handler on publish, unpublish and remove.

```csharp
public sealed class CategoryCatalog
{
    public const string CacheKey = "Blog.Categories";

    private readonly IMemoryCache _memoryCache;
    private readonly ISignal _signal;
    private readonly ISession _session;

    public CategoryCatalog(IMemoryCache memoryCache, ISignal signal, ISession session)
    {
        _memoryCache = memoryCache;
        _signal = signal;
        _session = session;
    }

    public Task<IReadOnlyList<CategoryEntry>> GetCategoriesAsync()
        => _memoryCache.GetOrCreateAsync<IReadOnlyList<CategoryEntry>>(CacheKey, async entry =>
        {
            entry.AddExpirationToken(_signal.GetToken(CacheKey));

            var rows = await _session
                .QueryIndex<ContentItemIndex>(x => x.ContentType == "Category" && x.Published)
                .ListAsync();

            return rows.Select(r => new CategoryEntry(r.ContentItemId, r.DisplayText)).ToArray();
        });
}

public sealed class CategoryCacheHandler : ContentHandlerBase
{
    private readonly ISignal _signal;

    public CategoryCacheHandler(ISignal signal) => _signal = signal;

    public override Task PublishedAsync(PublishContentContext context) => SignalIfCategory(context.ContentItem);
    public override Task UnpublishedAsync(PublishContentContext context) => SignalIfCategory(context.ContentItem);
    public override Task RemovedAsync(RemoveContentContext context) => SignalIfCategory(context.ContentItem);

    private Task SignalIfCategory(ContentItem item)
    {
        if (item.ContentType == "Category")
        {
            _signal.DeferredSignalToken(CategoryCatalog.CacheKey);
        }

        return Task.CompletedTask;
    }
}
```

`DeferredSignalToken` signals at the end of the shell scope, after the session commits, so a concurrent reader does not repopulate the cache with pre-commit data. `IMemoryCache` in OrchardCore is per tenant, so the key does not need a tenant prefix; a process-wide static cache would.

### 9. Cache keys that never hit, and unbounded keys

Bad: the key contains a per-request value, and user input creates unlimited entries.

```csharp
var key = $"search:{HttpContext.TraceIdentifier}:{term}";
var results = await _memoryCache.GetOrCreateAsync(key, entry => SearchAsync(term));
```

Good: the key contains only what the value depends on, input is normalized and bounded, and entries expire.

```csharp
var normalized = term.Trim().ToUpperInvariant();
if (normalized.Length > 64)
{
    return await SearchAsync(normalized);
}

var key = $"search:{normalized}";
var results = await _memoryCache.GetOrCreateAsync(key, entry =>
{
    entry.SlidingExpiration = TimeSpan.FromMinutes(5);
    entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(30);
    entry.Size = 1; // required only when the cache is configured with a SizeLimit
    return SearchAsync(normalized);
});
```

Whether caching free-text search is worthwhile at all depends on the hit rate; if every term is different, the cache only costs memory.

### 10. Distributed cache used sensibly

Bad: a network round trip and serialization for a value cheaper to compute than to fetch, on every call in a loop.

```csharp
foreach (var post in posts)
{
    var json = await _distributedCache.GetStringAsync($"wordcount:{post.ContentItemId}");
    var count = json is null ? CountWords(post) : int.Parse(json);
    // ...
}
```

Good: compute cheap values locally; use the distributed cache for expensive, shareable results with explicit expiry, fetched once.

```csharp
var key = "Blog.ArchiveSummary";
var json = await _distributedCache.GetStringAsync(key);

ArchiveSummary summary;
if (json is null)
{
    summary = await BuildArchiveSummaryAsync(); // several aggregate SQL calls
    await _distributedCache.SetStringAsync(
        key,
        JsonSerializer.Serialize(summary),
        new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(10) });
}
else
{
    summary = JsonSerializer.Deserialize<ArchiveSummary>(json);
}
```

In a multi-node farm, local `IMemoryCache` entries invalidated with `ISignal` stay consistent only when a distributed signal implementation (for example the Redis bus) is configured; otherwise prefer the document manager or the distributed cache for data that must agree across nodes.

### 11. Shared settings documents through `IDocumentManager`

Bad: loads and deserializes a large settings document from the database on every request, and mutates the instance it got from a read path.

```csharp
var doc = await _session.Query<NotificationRules>().FirstOrDefaultAsync();
doc.LastRead = DateTime.UtcNow; // mutating shared data on a read path
```

Good: read the immutable cached instance on hot paths; load the mutable one only when updating.

```csharp
// Read path: served from cache, invalidated by the document identifier.
var rules = await _documentManager.GetOrCreateImmutableAsync();

// Write path: tracked instance, saved and cache updated on commit.
var editable = await _documentManager.GetOrCreateMutableAsync();
editable.Rules.Add(newRule);
await _documentManager.UpdateAsync(editable);
```

The same reasoning applies to site settings: `ISiteService.GetSiteSettingsAsync()` and `GetSettingsAsync<T>()` read a cached document, so calling them per request is fine; `LoadSiteSettingsAsync()` loads a mutable copy and belongs in update code only.

### 12. Sync-over-async on request paths

Bad: blocks a thread-pool thread for every call.

```csharp
public string GetGreeting()
{
    var settings = _siteService.GetSiteSettingsAsync().Result;
    var user = _userManager.FindByNameAsync(_httpContextAccessor.HttpContext.User.Identity.Name)
        .GetAwaiter().GetResult();

    return $"{settings.SiteName}: {user?.UserName}";
}
```

Good: async all the way up.

```csharp
public async Task<string> GetGreetingAsync()
{
    var settings = await _siteService.GetSiteSettingsAsync();
    var name = _httpContextAccessor.HttpContext?.User.Identity?.Name;
    var user = name is null ? null : await _userManager.FindByNameAsync(name);

    return $"{settings.SiteName}: {user?.UserName}";
}
```

If an interface forces a synchronous signature (some framework callbacks do), prefer changing the design: precompute the value asynchronously earlier in the pipeline and pass it in. On a hot path where this can starve the pool, the finding belongs to concurrency; keep it here only for cold paths.

### 13. Lazy work in display drivers

Bad: the database query runs whenever the driver is invoked, even if placement hides the shape or the display type does not show it.

```csharp
public override async Task<IDisplayResult> DisplayAsync(BlogPostPart part, BuildPartDisplayContext context)
{
    var comments = await _session
        .Query<ContentItem, CommentIndex>(x => x.PostId == part.ContentItem.ContentItemId)
        .ListAsync();

    return Initialize<CommentsViewModel>("BlogPostPart_Comments", m => m.Comments = comments)
        .Location("Detail", "Content:10");
}
```

Good: the query is inside the initialize callback and bounded; it runs only if the shape is actually built for a display type that places it.

```csharp
public override IDisplayResult Display(BlogPostPart part, BuildPartDisplayContext context)
    => Initialize<CommentsViewModel>("BlogPostPart_Comments", async m =>
        {
            m.Comments = await _session
                .Query<ContentItem, CommentIndex>(x => x.PostId == part.ContentItem.ContentItemId)
                .OrderByDescending(x => x.CreatedUtc)
                .Take(50)
                .ListAsync();
        })
        .Location("Detail", "Content:10");
```

For conditional shapes, `.RenderWhen(async () => ...)` prevents building a shape whose content would be empty.

### 14. Shape caching with contexts and tags

Bad: an expensive menu-like widget rebuilt on every page, or cached without invalidation and without the contexts it varies by.

```csharp
return Initialize<LatestPostsViewModel>("LatestPosts", async m => m.Posts = await LoadLatestAsync())
    .Location("Content:5")
    .Cache("latest-posts"); // varies by culture, never evicted on publish
```

Good: declared contexts, a tag evicted when posts change, and a bounded expiry as a safety net.

```csharp
return Initialize<LatestPostsViewModel>("LatestPosts", async m => m.Posts = await LoadLatestAsync())
    .Location("Content:5")
    .Cache("latest-posts", cache => cache
        .AddContext("culture")
        .AddTag("blogpost-latest")
        .WithExpiryAfter(TimeSpan.FromHours(1)));

// In a content handler on publish/unpublish of a BlogPost:
await _tagCache.RemoveTagAsync("blogpost-latest");
```

Adding `"user"` as a context makes one cache entry per user; do it only when the output really differs per user, otherwise the cache becomes a memory cost with almost no hits.

### 15. Hidden N+1 in templates

Bad: a Liquid loop calls a filter that loads one item per iteration.

```liquid
{% for id in Model.ContentItem.Content.FeaturedPosts.ContentItemIds %}
  {% assign post = id | content_item_id %}
  <a href="{{ post | display_url }}">{{ post.DisplayText }}</a>
{% endfor %}
```

Good: load the whole set in one call (the filter accepts an array), then loop over the loaded items.

```liquid
{% assign posts = Model.ContentItem.Content.FeaturedPosts.ContentItemIds | content_item_id %}
{% for post in posts %}
  <a href="{{ post | display_url }}">{{ post.DisplayText }}</a>
{% endfor %}
```

The same applies to Razor views that call `await Orchard.GetContentItemByIdAsync(id)` inside a `foreach`; prefer loading in the driver or a batch helper.

### 16. Hot-path allocations: regex, lookups, string building

Bad: regex constructed per call, quadratic membership tests, concatenation in a loop.

```csharp
public string BuildTagLinks(IEnumerable<string> tags, List<string> blocked)
{
    var html = "";
    foreach (var tag in tags)
    {
        if (blocked.Contains(tag))
        {
            continue;
        }

        var slug = new Regex("[^a-z0-9]+").Replace(tag.ToLowerInvariant(), "-");
        html += $"<a href=\"/tag/{slug}\">{HtmlEncoder.Default.Encode(tag)}</a>";
    }

    return html;
}
```

Good: static compiled regex, hash set lookup, one builder.

```csharp
[GeneratedRegex("[^a-z0-9]+")]
private static partial Regex NonSlugChars();

public string BuildTagLinks(IEnumerable<string> tags, IReadOnlySet<string> blocked)
{
    var builder = new StringBuilder();
    foreach (var tag in tags)
    {
        if (blocked.Contains(tag))
        {
            continue;
        }

        var slug = NonSlugChars().Replace(tag.ToLowerInvariant(), "-");
        builder.Append("<a href=\"/tag/").Append(slug).Append("\">")
               .Append(HtmlEncoder.Default.Encode(tag)).Append("</a>");
    }

    return builder.ToString();
}
```

This is worth reporting only when the code runs per request or per item; in a one-time migration the difference is irrelevant.

### 17. Bulk work in background tasks

Bad: loads every candidate, tracks everything in one session, never flushes, ignores cancellation, and runs every minute.

```csharp
[BackgroundTask(Title = "Expire submissions", Schedule = "* * * * *")]
public sealed class ExpireSubmissionsTask : IBackgroundTask
{
    public async Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken)
    {
        var session = serviceProvider.GetRequiredService<ISession>();
        var all = await session.Query<ContentItem, ContentItemIndex>(x => x.ContentType == "FormSubmission").ListAsync();

        foreach (var item in all.Where(x => x.CreatedUtc < DateTime.UtcNow.AddDays(-90)))
        {
            session.Delete(item);
        }
    }
}
```

Good: the predicate is in SQL, batches are bounded, each batch commits, cancellation is honoured, the schedule matches the need.

```csharp
[BackgroundTask(Title = "Expire submissions", Schedule = "15 3 * * *", Description = "Deletes form submissions older than 90 days.")]
public sealed class ExpireSubmissionsTask : IBackgroundTask
{
    private const int BatchSize = 200;

    public async Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken)
    {
        var session = serviceProvider.GetRequiredService<ISession>();
        var threshold = DateTime.UtcNow.AddDays(-90);

        while (!cancellationToken.IsCancellationRequested)
        {
            var batch = await session
                .Query<ContentItem, ContentItemIndex>(x =>
                    x.ContentType == "FormSubmission" && x.CreatedUtc < threshold)
                .Take(BatchSize)
                .ListAsync(cancellationToken);

            var count = 0;
            foreach (var item in batch)
            {
                session.Delete(item);
                count++;
            }

            if (count == 0)
            {
                break;
            }

            await session.SaveChangesAsync(cancellationToken);
        }
    }
}
```

Deleting through `IContentManager.RemoveAsync` instead runs handlers (and is often required for correctness); the batching and cancellation advice still applies.

### 18. Independent external calls

Bad: three independent HTTP calls awaited in sequence, with a new client each time.

```csharp
using var client = new HttpClient();
var weather = await client.GetStringAsync(weatherUrl);
var rates = await client.GetStringAsync(ratesUrl);
var news = await client.GetStringAsync(newsUrl);
```

Good: a factory-managed client and concurrent requests with a timeout.

```csharp
var client = _httpClientFactory.CreateClient("Dashboard");
using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
cts.CancelAfter(TimeSpan.FromSeconds(5));

var weatherTask = client.GetStringAsync(weatherUrl, cts.Token);
var ratesTask = client.GetStringAsync(ratesUrl, cts.Token);
var newsTask = client.GetStringAsync(newsUrl, cts.Token);

await Task.WhenAll(weatherTask, ratesTask, newsTask);
```

Never apply this to `ISession` or `IContentManager` calls on the same scope: a YesSql session is not thread-safe and its calls must be awaited one at a time.

### 19. Per-request memoization of a value used by many components

Bad: several drivers, a view component and a Liquid filter each compute the same per-request value (the current user's profile item, the visitor's region, a permission-derived set) and each pays the database round trip.

```csharp
public sealed class AuthorBadgeDriver : ContentPartDisplayDriver<BlogPostPart>
{
    private readonly ISession _session;
    private readonly IHttpContextAccessor _httpContextAccessor;

    public AuthorBadgeDriver(ISession session, IHttpContextAccessor httpContextAccessor)
    {
        _session = session;
        _httpContextAccessor = httpContextAccessor;
    }

    public override IDisplayResult Display(BlogPostPart part, BuildPartDisplayContext context)
        => Initialize<AuthorBadgeViewModel>("AuthorBadge", async m =>
        {
            var userName = _httpContextAccessor.HttpContext?.User.Identity?.Name;
            var normalized = userName?.ToUpperInvariant();

            // Runs once per post on a summary page of 20 posts.
            m.Viewer = await _session
                .Query<User, UserIndex>(u => u.NormalizedUserName == normalized)
                .FirstOrDefaultAsync();
        });
}
```

Good: a scoped service computes the value once per request and every consumer shares the result.

```csharp
public sealed class CurrentViewerAccessor
{
    private readonly ISession _session;
    private readonly IHttpContextAccessor _httpContextAccessor;
    private Task<User> _viewer;

    public CurrentViewerAccessor(ISession session, IHttpContextAccessor httpContextAccessor)
    {
        _session = session;
        _httpContextAccessor = httpContextAccessor;
    }

    public Task<User> GetViewerAsync() => _viewer ??= LoadAsync();

    private async Task<User> LoadAsync()
    {
        var name = _httpContextAccessor.HttpContext?.User.Identity?.Name;
        if (string.IsNullOrEmpty(name))
        {
            return null;
        }

        var normalized = name.ToUpperInvariant();
        return await _session
            .Query<User, UserIndex>(u => u.NormalizedUserName == normalized)
            .FirstOrDefaultAsync();
    }
}

// Startup: services.AddScoped<CurrentViewerAccessor>();
```

Register it as scoped, never as a singleton: a singleton would share one visitor's data with every request (a correctness and tenancy defect, not a performance gain). Caching the `Task` rather than the result also avoids two consumers starting the same load when they run back to back.

### 20. Expensive content handlers multiplied by bulk loading

Bad: a loading handler runs a database call for every content item that is loaded. Every `ListAsync(_contentManager)`, every batch `GetAsync(ids)`, every index rebuild and every import pays it once per item.

```csharp
public sealed class EventPartHandler : ContentPartHandler<EventPart>
{
    private readonly ISession _session;

    public EventPartHandler(ISession session) => _session = session;

    public override async Task LoadingAsync(LoadContentContext context, EventPart part)
    {
        part.AttendeeCount = await _session
            .QueryIndex<AttendeeIndex>(x => x.EventId == part.ContentItem.ContentItemId)
            .CountAsync();
    }
}
```

Good: keep handlers cheap, and compute derived data where it is shown (inside the lazy driver callback, batched for the visible page) or store it on the item when it changes.

```csharp
public sealed class EventPartDisplayDriver : ContentPartDisplayDriver<EventPart>
{
    private readonly ISession _session;

    public EventPartDisplayDriver(ISession session) => _session = session;

    public override IDisplayResult Display(EventPart part, BuildPartDisplayContext context)
        => Initialize<EventAttendeesViewModel>("EventPart_Attendees", async m =>
        {
            m.AttendeeCount = await _session
                .QueryIndex<AttendeeIndex>(x => x.EventId == part.ContentItem.ContentItemId)
                .CountAsync();
        })
        .Location("Detail", "Content:20"); // only on the detail page, not on summaries
}
```

If the count is needed in a summary of many events, aggregate once with a reduce index (`ReduceIndex` grouped by event id) or a single query over the visible ids, instead of a count per item. The same reasoning applies to index providers: a `Map` that issues database calls per item slows down every save and every full reindex.

## Not a problem

These look like performance problems but usually are not. Reporting them lowers precision; check the conditions before reporting.

- **`ListAsync()` without `Take` on a small, bounded set.** Querying all content types' definitions, all roles, all workflow types of one kind on an admin screen, or all items of a type that is structurally small (a handful of settings-like items) is acceptable. Report unbounded loading only when the set grows with user-generated content or traffic.
- **Database calls in admin-only, low-frequency actions.** An admin edit screen that runs five database calls is fine. Apply front-end standards only to front-end paths, per-item code, and endpoints exposed to anonymous users.
- **Database calls in migrations, recipes, setup and deployment steps.** They run once or rarely. Loading everything in a migration's `UpdateFrom` to transform data is normal, as long as very large data sets are batched (and that is a robustness concern more than a speed one).
- **`GetAsync(id)` for a single item outside any loop.** Loading one content item by id is the normal pattern. It is only an N+1 when it is repeated per element.
- **`GetSiteSettingsAsync()` or `GetSettingsAsync<T>()` called per request.** The site settings document is cached by the document manager; repeated calls are cheap. The same holds for `IContentDefinitionManager.GetTypeDefinitionAsync`, which reads from a cached document.
- **`IDocumentManager<T>.GetOrCreateImmutableAsync()` on hot paths.** It is backed by a memory cache and a distributed identifier check; it is designed for frequent reads.
- **Repeated reads of the same document id in one session.** YesSql's identity map returns the already loaded instance for documents it is tracking; a second `GetAsync` by document id in the same session does not necessarily cost a second deserialization. Do not report it unless it clearly results in repeated round trips in a loop.
- **`IMemoryCache` without a tenant prefix in the key.** In OrchardCore each tenant has its own service container, so an injected `IMemoryCache` is already per tenant. Only static or host-level caches need tenant-aware keys (and that is a tenancy topic anyway).
- **No cache on data that is already cached one layer down.** Wrapping `GetSiteSettingsAsync` or the document manager in another `IMemoryCache` adds no value; its absence is not a defect.
- **`ToList()` or `ToArray()` once before multiple enumerations.** Materializing to avoid repeated enumeration is the correct pattern, not wasteful allocation.
- **LINQ in non-hot code.** LINQ over a few dozen in-memory items in a controller action or a driver is fine. Micro-optimizations (replacing `Any()` with a `for` loop, avoiding a lambda) are not findings unless the code runs in a tight loop with large inputs and you can explain the measurable effect.
- **`async` methods that complete synchronously.** Returning `Task.CompletedTask` or `Task.FromResult` from a handler override is the standard pattern for base classes like `ContentPartHandler<T>`; it costs almost nothing.
- **`ValueTask` vs `Task` choices.** Using `Task` where `ValueTask` could save an allocation is not worth reporting outside library hot paths.
- **`.Result` on a task that has already been awaited or is known complete.** For example after `await Task.WhenAll(a, b)`, reading `a.Result` does not block. Check whether the task is guaranteed complete before reporting.
- **`ConfigureAwait(false)` missing.** ASP.NET Core has no synchronization context; omitting `ConfigureAwait(false)` in application and module code is normal and does not cause deadlocks or measurable slowdowns. OrchardCore code generally does not use it.
- **`Task.Run` in a background task or startup code.** Offloading CPU-heavy work outside the request pipeline, or deliberately starting work in a background service, is a valid use.
- **Shape caching absent on cheap shapes.** A shape that renders a few fields from an already loaded content item does not need `.Cache(...)`; caching it can cost more than rendering it.
- **Shapes cached with a `"user"` context where output really is per user.** Correct, if the output varies by user; flag it only when the output is the same for everybody.
- **Lazy `Initialize` callbacks that query the database.** Querying inside the initialize lambda is the recommended place; do not report the query itself, only whether it is bounded and whether it runs per item.
- **`QueryIndex` followed by `GetAsync(ids)`.** Querying index rows to get ids, then batch-loading the documents, is a legitimate two-step pattern (one index query plus one document query). It is not an N+1.
- **`CountAsync` plus a paged `ListAsync`.** Two database calls for a paged list with a total count is the standard pager pattern.
- **`Skip`/`Take` with large offsets on admin screens.** Offset paging gets slower at deep pages, but for admin screens this is accepted practice in OrchardCore; report it only on public, crawlable endpoints where deep offsets are likely and keyset paging is clearly feasible.
- **`session.SaveChangesAsync()` not called explicitly in request code.** OrchardCore commits the session at the end of the request scope; missing explicit calls in controllers is the norm. In background tasks the scope also commits at the end, but explicit batch commits help with large volumes.
- **Database calls inside loops that are bounded by a small constant.** Looping over two or three fixed configuration keys and querying each is not an N+1 worth reporting.
- **`JsonSerializer` use in deployment steps, recipes or API endpoints whose job is to serialize.** Serialization is the work, not overhead.
- **Large `IsIn` id sets that come from a page of results.** Ids from one page (20 to 100 items) are fine in a single `IsIn`.
- **`Query<T, TIndex>` followed by `With<TOtherIndex>()`.** Joining a second index in one YesSql query is a single SQL statement, not an extra round trip; it is the right way to filter on two indexes at once.
- **Handlers that only read data already on the item.** A `LoadingAsync` or `UpdatedAsync` override that sets defaults from the item's own JSON, without database or network access, costs microseconds even when multiplied by bulk loads.
- **`IContentManager.NewAsync` or `CloneAsync` in admin actions.** These build items from definitions and are meant for create flows; they are not hot.
- **Scoped services that cache per request.** Memoizing a value in a scoped service (pattern 19) is not a stale-cache risk; the cache dies with the request.
- **`IDistributedCache` absent in a single-node site.** Not using a distributed cache is a deployment choice, not a defect; flag missing distribution only when the code assumes several nodes and keeps per-node state that must agree.
- **Logging calls with structured templates.** `_logger.LogDebug("Loaded {Count} items", count)` is cheap when the level is disabled. Interpolated strings passed to logging (`LogDebug($"...")`) allocate even when disabled; report that only on genuinely hot loops.
- **Exceptions thrown on genuinely exceptional paths.** Throwing on invalid input or a missing item is normal. Exceptions used as control flow inside a per-item loop are a performance finding; a single throw per failed request is not.

## Severity

Rate on impact, frequency and growth. Always state the estimated cost ("one query per item on the front-end listing; 50 round trips per page view at default page size") so the rating is traceable.

**Critical**

- The cost grows with total data volume on a path hit by every visitor or by anonymous users, and can make the site unusable: loading every document of a growing type on the home page, in middleware or in the layout; an unauthenticated endpoint that lets a client request unbounded result sizes or trigger a full scan per request; unbounded cache growth keyed on anonymous input that can exhaust memory.
- Synchronous file or network I/O in middleware or another component that runs on every request, so that moderate load leads to site-wide stalls (blocking on tasks with the same effect is rated under concurrency).
- A background task that, as data grows, runs longer than its schedule interval and overlaps or holds a huge transaction, blocking other work.

**High**

- N+1 on a front-end path or in per-item display code (summary drivers, list item templates, Liquid filters in loops) where the number of round trips equals the number of items shown.
- Unbounded `ListAsync` or in-memory paging on a frequently used page, even if authenticated, when the collection grows with content.
- Missing invalidation on a cache whose staleness affects what visitors see for long periods, or a missing cache on expensive, hot, rarely changing data that dominates page time.
- Filters that cannot use any index on a large, growing table on a hot path (filtering on unmapped document data, transformations on indexed columns).
- Bulk operations (imports, admin bulk actions) that track unbounded numbers of documents in one session and can run out of memory or time out.

**Medium**

- N+1 or unbounded loading on admin pages that are used regularly and whose data grows (content listings, user management), where the slowdown is noticeable but limited to editors.
- Cache keys that make the hit rate poor, shape caches with missing contexts that cause frequent misses, or caches without size or expiry bounds keyed on authenticated input.
- Expensive work in a driver outside the lazy callback, running for display types that never show the shape.
- `.Result`/`.Wait()` on I/O in less frequent request code (an admin action, a rarely called API).
- Count or existence checks that load documents on a moderately frequent path.
- A background task with a schedule much tighter than needed or a whole-store scan that will become a problem as data grows.

**Low**

- Allocation and CPU inefficiencies on warm paths (regex per call, string concatenation, repeated enumeration) with modest inputs.
- One redundant query per request that does not grow with data.
- Missing `CancellationToken` propagation in short operations.
- Sequential awaits of independent external calls where total latency is small.
- Offset paging at deep pages on public listings where deep pages are rarely requested.

Downgrade a finding by one level when the path is clearly rare (admin-only, setup, recipe), when the input is structurally bounded and small, or when an outer cache already absorbs the cost (for example a shape cache around the driver doing the work). Upgrade by one level when the path is reachable anonymously and the cost is controlled by request input, or when the code runs inside a content handler or index provider that multiplies it across bulk operations. Do not report pure micro-optimizations without a hot path and a plausible scale; a performance finding needs a frequency and a growth story, not only a pattern match.

# Reference: Code quality and maintainability

## Scope

This reference covers **code quality and maintainability** in OrchardCore modules and the .NET code around them. A quality finding is a defect in how the code is built that makes it wrong in an edge case, hard to change safely, hard to test, or inconsistent with the conventions the rest of the code base relies on. The question to ask for every candidate is: "Will this cost a maintainer real time or cause a real failure, and can I show where?" If the answer depends on personal taste, it is not a finding.

What belongs here:

- **Duplication** that has already drifted or is very likely to drift: the same validation, mapping, or business rule written twice in a driver and a controller, two copies of a content-type check with different spellings, copy-pasted blocks in which one copy received a fix and the other did not.
- **Dead code**: unused private members, unused parameters, unreachable branches, flags that are written but never read, commented-out code left without explanation, services registered but never resolved, view models with properties no view uses.
- **Error handling and logging**: swallowed exceptions, catch blocks that hide the cause, rethrowing that destroys the stack trace, log calls with interpolated strings instead of message templates, missing exception argument, wrong log level, user-facing messages that leak internal detail (as a quality matter of message design; leaking secrets is security).
- **Null handling**: dereferencing values that OrchardCore documents as possibly null (a missing content item, a part not attached to the type, an absent setting, an empty route value), inconsistent contracts where one method returns null and its sibling returns an empty collection, defensive checks in the wrong layer.
- **Responsibilities and size**: classes and methods that do too many unrelated things (a controller that runs the database query, maps, validates, notifies, and triggers workflows inline), deep nesting, long parameter sets, boolean flag parameters that switch behaviour.
- **Naming and clarity**: misleading names, async methods without the `Async` suffix, names that disagree with what the code does, magic strings for content types, part names, shape types, and setting keys.
- **OrchardCore conventions**: display driver shape, content handler usage, migration versioning, localization with `IStringLocalizer`/`IHtmlLocalizer`, notifier usage, `Startup` registration idioms, the options-versus-DI guidance for extension points.
- **Code style from `.editorconfig` and analyzers**, but only where the rule is enforced as a warning or is a strong project convention (file-scoped namespaces, braces, `_camelCase` private fields, `s_` prefix for private static fields, PascalCase constants, accessibility modifiers, usings outside the namespace, unused private members and parameters). Style that the configuration marks as silent or suggestion-only is not a finding on its own.
- **Testability**: hidden dependencies on `DateTime.Now`, static service locators, `new` of collaborators that should be injected, logic buried in Razor views or Liquid templates where no test can reach it.

What belongs to another area (report it there, not here, to avoid duplicate findings):

- **Security**: missing or wrong authorization (`IAuthorizationService`, permissions, admin attributes), anti-forgery, output encoding and `Html.Raw`, HTML sanitization, raw SQL and parameters, path traversal, open redirects, unsafe deserialization, secrets in settings or logs, authentication flows. If a swallowed exception causes an authorization check to be skipped, the finding is a security finding; mention the error handling inside it rather than filing a second one.
- **Performance**: N+1 YesSql access, unbounded result sets, missing paging, cache misuse, allocations in hot paths, expensive shape rendering, sync-over-async as a throughput issue. A duplicated query is a quality issue only if the problem is that the two copies disagree; if the problem is that the work is done twice per request, it is performance.
- **Concurrency**: `async void`, unawaited tasks, `.Result`/`.Wait()`, locks, shared mutable state in singletons, cancellation tokens, distributed locks, races. A fire-and-forget call that swallows its own exceptions is concurrency first.
- **Tenancy**: per-tenant service lifetimes, static state shared across tenant shells, cache keys without a tenant component, feature dependencies and `[Feature]`/`[RequireFeatures]` attributes, startup ordering. A static field is a quality issue only when the problem is testability or hidden coupling inside one shell; if it leaks state between tenant shells, it is tenancy.
- **Functional correctness that is specific to a domain rule** (wrong outcome of a business calculation) is reported in whichever area best explains the impact; if none fits, report it here, as long as you can show the wrong behaviour.

When in doubt, choose the area where the **consequence** lives, not where the code smell lives. One root cause gives one finding.

## How to analyse

Work from structure to detail. Quality problems are relative to their surroundings, so read enough of the module to know what "normal" looks like before judging anything.

**1. Map the module before reading code.**

- Open `Manifest.cs` to learn the features, their dependencies, and the module's purpose.
- Open every `Startup.cs` (there may be several classes, one per feature) and list what is registered: content parts with their drivers and handlers, data migrations, permission providers, navigation providers, background tasks, recipe steps, deployment sources, Liquid filters, workflow activities. This list is your table of contents.
- Note anything registered that you cannot find a use for, and anything used that you cannot find registered. Both are dead-code or wiring candidates.
- Skim the folder layout: `Controllers`, `Drivers`, `Handlers`, `Models`, `ViewModels`, `Services`, `Indexes`, `Settings`, `Views`, `Recipes`, `Deployment`, `Workflows`. A file in the wrong folder is not a finding, but it hints at responsibilities that leaked.

**2. Establish the local norms.**

- Read two or three representative files (one driver, one handler, one controller or service) and note the conventions the module follows: how it localizes, how it logs, how it validates, how it reports errors to the user, how it names things.
- Compare those norms with the rest of OrchardCore. A module that deviates from the platform idiom everywhere may simply be older; a single file that deviates from its own module is more likely an actual defect.

**3. Follow each feature end to end.**

- For an editor flow: controller or admin action, then `IContentManager` or the service, then the display driver `Edit` and `UpdateAsync`, then the handler events (`UpdatingAsync`, `UpdatedAsync`, `PublishingAsync`, `PublishedAsync`), then the index provider, then the view. At each step ask what happens when the input is null, empty, malformed, or the part is missing.
- For a background or event flow: the trigger (background task, workflow activity, recipe step, deployment step), then the service it calls, then where errors go. Follow every exception to the place it ends up: logged, shown to the user, rethrown, or lost.
- For settings: the settings model, its driver, where it is read (`ISiteService`, part settings via `GetSettings<T>()`), and what happens when it has never been saved.

**4. Look for pairs and copies.**

- Search the module for the same literal string (content type names, part names, setting keys, shape names) and for similar method names. Every repeated literal is a place where a rename will be missed.
- When you find two similar blocks, diff them mentally line by line. The finding is strongest when the copies already differ in a way that matters (one trims input, the other does not; one checks for null, the other does not).

**5. Check each catch, each null, each return.**

- For every `try`/`catch`: what is caught, is it logged with the exception object, is the caller told, is the state left consistent.
- For every value that can be null by contract (`GetAsync`, `As<T>()`, `FirstOrDefaultAsync`, `GetSettings<T>()` on a missing section, `HttpContext.User` claims, route values, deserialised JSON), is there a check, and is the check in the right place.
- For every public method: does it return a consistent shape (never null for collections, a clear result for failures), and does its name say what it returns.

**6. Apply the style rules last and sparingly.**

- Only report style that the project enforces as a warning or treats as a strong convention, and only when it is new or localized enough that a fix is cheap. A module that consistently uses an older style is one low finding at most, not one per file.

**7. Verify before you write.**

- Confirm that dead code is really dead: search for reflection-based use (shape names in views, `nameof` in placement, Liquid member access, recipe JSON property names, attribute routing, DI registrations by type). Many OrchardCore classes are found by convention, not by direct reference.
- Confirm that a null is really possible on a reachable path. Point to the API that can return it and the input that triggers it.
- Confirm that duplication is real duplication and not two similar-looking implementations of different rules.

**8. Write the finding.**

- Location: file and member, as precise as possible.
- Evidence: the lines or the behaviour that show the problem.
- Consequence: what breaks, for whom, and when (a crash on a missing part, a silent failure in a recipe, a fix applied to one of two copies).
- Fix: the smallest change that removes the problem, in the project's idiom.
- Severity: from the section below, justified by the consequence, not by the size of the smell.

## Checklist

1. **Exceptions are not swallowed.** Every `catch` either handles the case, logs it with the exception object, or rethrows.
   An empty or comment-only catch turns a failure into silent wrong behaviour that nobody can diagnose.
2. **Catch blocks are narrow.** Code catches the specific exception it expects (`JsonException`, `FormatException`, `HttpRequestException`) rather than `Exception`, unless it is a top-level boundary.
   Broad catches also trap programming errors such as `NullReferenceException` and hide bugs.
3. **Rethrow keeps the stack.** Use `throw;`, not `throw ex;`, and wrap only when adding context, passing the original as the inner exception.
   `throw ex;` resets the stack trace, so the logged failure points to the catch block instead of the real cause.
4. **Logging uses message templates.** `_logger.LogWarning("Could not find '{ContentItemId}'.", id)`, not string interpolation or concatenation.
   Templates keep structured properties for log search and avoid formatting cost when the level is disabled.
5. **The exception is passed to the logger.** `LogError(ex, "...")`, not `LogError(ex.Message)` or `LogError("..." + ex)`.
   Without the exception argument the stack trace and inner exceptions are lost.
6. **Log levels match the situation.** Expected, recoverable conditions are `Debug` or `Information`; unexpected failures are `Warning` or `Error`; `Critical` is for a host-level outage.
   Errors logged as `Information` disappear in production configurations, and noise logged as `Error` hides real errors.
7. **Logger category is the owning class.** Inject `ILogger<ThisClass>`, not `ILogger<SomeOtherClass>` copied from elsewhere.
   A wrong category routes messages to the wrong filter and misleads whoever reads the log.
8. **User feedback and logs are separated.** Notifier messages and model state errors are short, localized, and free of exception text; detail goes to the log.
   Showing `ex.Message` to editors is confusing, untranslatable, and may change between library versions.
9. **Failures are reported to the caller.** Recipe steps add to the execution errors, drivers add model state errors, services return a result or throw; nothing just returns quietly.
   A recipe or import that reports success after skipping data is a data-loss bug in disguise.
10. **Null-returning APIs are checked.** `IContentManager.GetAsync`, `As<T>()`, `FirstOrDefaultAsync`, `GetSettings<T>()` on missing data, and dictionary lookups are checked before use.
    These calls return null in normal operation (deleted item, part removed from the type, settings never saved).
11. **Nulls are handled at the boundary.** Validate inputs at the controller, driver, or recipe step, and keep inner services free of repeated defensive checks.
    Checks scattered through every layer make it unclear which layer owns the contract, and some paths are always missed.
12. **Collections are never null.** Methods and properties that return sequences return empty ones, and models initialise collection properties.
    Callers then need no null checks and `foreach` never throws on a fresh or deserialised object.
13. **Guard clauses use the framework helpers.** `ArgumentNullException.ThrowIfNull`, `ArgumentException.ThrowIfNullOrEmpty` for public APIs where null is a programming error.
    They give a correct parameter name and consistent messages for free.
14. **String checks are exact.** `string.IsNullOrWhiteSpace` where whitespace is meaningless, `string.Equals(a, b, StringComparison.OrdinalIgnoreCase)` for identifiers.
    `== ""` misses null and whitespace; culture-sensitive comparison of identifiers fails in some cultures.
15. **No duplicated business rules.** The same validation, normalisation, or decision is implemented once and called from each place that needs it.
    Two copies drift: a fix lands in one, the other keeps the bug.
16. **No duplicated literals for identifiers.** Content type names, part names, shape types, setting keys, and route names are constants or `nameof`.
    A rename or typo in one copy breaks the feature silently, because strings are not checked by the compiler.
17. **No copy-pasted branches.** `if`/`switch` arms with nearly identical bodies are merged or parameterised.
    Near-identical arms are where subtle differences hide, and they double the code to read.
18. **No unused private members.** Private fields, methods, and properties that nothing reads are removed (IDE0051 and IDE0052 are warnings in this code base).
    Dead members suggest a feature that is half-finished or half-removed and mislead the reader.
19. **No unused parameters.** Parameters that a non-override, non-interface method ignores are removed (IDE0060 is a warning).
    An unused parameter implies the method does something with it, and callers build values for nothing.
20. **No unreachable or always-true code.** Conditions that can never change, branches after unconditional returns, and settings that are always overwritten are removed.
    They make readers reason about states that never occur.
21. **No commented-out code without a reason.** Disabled code is deleted (history keeps it) unless a comment explains why it must stay, as in legacy migration notes.
    Unexplained commented code rots and nobody dares to remove it later.
22. **No orphaned registrations and files.** Every registered service, driver, handler, and migration is used; every view model, view, and resource is referenced.
    Orphans cost startup time and confuse anyone searching for where behaviour comes from.
23. **Classes have one reason to change.** Controllers coordinate; services hold rules; drivers map parts to shapes; handlers react to lifecycle events; index providers map documents.
    A class that mixes these grows without bound and cannot be tested in parts.
24. **Methods are short enough to read.** Long methods with several levels of nesting are split into named steps or flattened with guard clauses.
    Deep nesting hides which branch handles which case and where errors are dropped.
25. **Parameter sets stay small and explicit.** More than four or five parameters, or any boolean flag that switches behaviour, is replaced by an options object or separate methods.
    `DoThing(item, true, false, null)` cannot be read at the call site.
26. **Names say what the code does.** A method named `GetX` does not save, a `Validate` does not mutate, a `ToViewModel` does not query the database.
    Misleading names are the most expensive kind of documentation bug.
27. **Async methods end with `Async`, and return `Task`/`ValueTask`.** This is a stated project convention.
    The suffix tells callers they must await; its absence invites missed awaits.
28. **User-facing text is localized.** Strings shown to users go through `S["..."]`, `H["..."]`, or `T["..."]`, with placeholders, never concatenation.
    Hard-coded text cannot be translated, and concatenated fragments cannot be reordered by translators.
29. **Localizer fields follow the platform idiom.** `IStringLocalizer S` and `IHtmlLocalizer H` assigned from `IStringLocalizer<T>`/`IHtmlLocalizer<T>`, with `T` being the owning class.
    A wrong generic argument puts strings into the wrong translation context and the `.pot` extraction misses them.
30. **Display drivers follow the driver contract.** `UpdateAsync` calls `TryUpdateModelAsync` with the driver `Prefix`, reports problems through `ModelState`, and returns `Edit(...)`.
    Deviations break editor re-display after validation errors and collide with other parts' fields.
31. **Drivers are thin.** Business rules called from a driver live in a service that the controller, API, and recipe paths can share.
    Rules written only in the driver are skipped when content is created through code, recipes, or GraphQL.
32. **Content handlers use the right event and base class.** Part-specific logic uses `ContentPartHandler<TPart>`; type-agnostic logic uses `ContentHandlerBase` and filters explicitly.
    A handler on the wrong event or base runs for every item or misses the state it needs.
33. **Migrations follow the versioning contract.** `CreateAsync` returns the latest version number; each `UpdateFromNAsync` returns `N + 1`; released steps are never edited.
    Editing or renumbering a released step leaves upgraded sites with a schema that new installs never see.
34. **Startup registration uses the platform helpers.** `AddContentPart<T>().UseDisplayDriver<D>()`, `AddDataMigration<M>()`, `AddPermissionProvider<P>()`, `AddNavigationProvider<N>()` and similar.
    Hand-rolled registrations drift from the intended lifetime and miss companion registrations.
35. **Extension points use options when local, DI when global.** Module-local strategies are listed in the feature's options; DI is for services with dependencies, state, or cross-module scope.
    Registering a stateless local type in DI only to enumerate it adds lifetime pitfalls with no benefit.
36. **Time and randomness are injected.** Use `IClock` for current time, and inject collaborators instead of creating them with `new` or resolving them from a static.
    Hidden `DateTime.Now` and statics make behaviour impossible to test and inconsistent across time zones.
37. **Logic is not buried in views.** Razor views and Liquid templates render; decisions, data access, and calculations happen in drivers, services, or view models.
    Logic in a view cannot be unit tested and is duplicated as soon as another view needs it.
38. **Style rules enforced as warnings are respected.** File-scoped namespaces, braces on all blocks, explicit accessibility modifiers, usings outside the namespace, `_camelCase` private fields, `s_camelCase` private static fields, PascalCase constants.
    Namespace form, braces, accessibility and using placement are build warnings; the naming rules are configured but `IDE1006` is set to silent, so field prefixes and constant casing are strong conventions rather than warnings. Violations are noise in every future diff.
39. **New classes are sealed by default, drivers internal sealed when possible.** This follows the project guidelines.
    Unsealed types invite inheritance that the author never designed for.
40. **Public contracts are documented and stable.** New or changed public interfaces and models in abstractions projects carry XML summaries, and enum values are not reordered.
    Other modules depend on these contracts; silent changes break them.
41. **Disposable resources are disposed.** `using` (preferably the simple `using var` form, which the style config prefers) around streams, readers, and scopes created by the code.
    Leaked streams hold file handles and make tests flaky on some platforms.
42. **Model binding and view model shape match.** View model properties correspond to the form fields that bind them, with no stale properties left behind after refactors.
    Stale properties look meaningful and get filled with defaults that a later reader may trust.
43. **Error paths leave state consistent.** When a multi-step operation fails part-way, the code either completes, compensates, or cancels the session (`ISession.CancelAsync` or by failing the request).
    Half-written content definitions or settings are harder to repair than a clear failure.
44. **Constants and settings have one source of truth.** Defaults such as page size or maximum length are defined once, near the setting, and referenced elsewhere.
    A default declared in the model, the driver, and the view will disagree after the first change.
45. **Import and export stay symmetric.** A deployment step and its matching recipe step write and read the same property names and shapes.
    When one side is renamed and the other is not, exported packages import as empty data without any error.
46. **Comments describe intent, not history, and are still true.** Comments that contradict the code, or TODOs that refer to work already done, are corrected or removed.
    A wrong comment is worse than none, because readers trust it over the code.

## Patterns in OrchardCore and .NET

Each pattern shows a bad and a good version. The code is invented and simplified; the APIs are real.

### P1. Swallowed exception in a recipe step

Bad: the step reports nothing when the payload is malformed, so an import looks successful while data was skipped.

```csharp
public sealed class EventCategoryStep : NamedRecipeStepHandler
{
    public EventCategoryStep() : base("EventCategories") { }

    protected override async Task HandleAsync(RecipeExecutionContext context)
    {
        try
        {
            var model = context.Step.ToObject<EventCategoryStepModel>();
            foreach (var category in model.Categories)
            {
                await _service.SaveAsync(category);
            }
        }
        catch (Exception)
        {
            // Ignore bad data.
        }
    }
}
```

Good: catch only what the step can explain, report it through the recipe errors, and let unexpected failures surface.

```csharp
protected override async Task HandleAsync(RecipeExecutionContext context)
{
    EventCategoryStepModel model;
    try
    {
        model = context.Step.ToObject<EventCategoryStepModel>();
    }
    catch (JsonException ex)
    {
        _logger.LogWarning(ex, "The '{StepName}' recipe step contains invalid JSON.", StepName);
        context.Errors.Add(S["The step '{0}' contains invalid data.", StepName]);
        return;
    }

    foreach (var category in model.Categories)
    {
        await _service.SaveAsync(category);
    }
}
```

### P2. Logging with interpolation and without the exception

Bad: the message is formatted even when the level is off, the item id is not a searchable property, and the stack trace is lost.

```csharp
catch (Exception ex)
{
    _logger.LogError($"Failed to send notification for {contentItem.ContentItemId}: {ex.Message}");
}
```

Good: a constant template, named placeholders, and the exception object as the first argument.

```csharp
catch (SmtpException ex)
{
    _logger.LogError(ex, "Failed to send the notification for content item '{ContentItemId}'.", contentItem.ContentItemId);
}
```

### P3. Rethrowing in a way that destroys the stack trace

Bad: `throw ex;` restarts the stack trace at this line, so the real origin is gone.

```csharp
try
{
    await _workflowManager.TriggerEventAsync(nameof(FormSubmittedEvent), input, correlationId);
}
catch (Exception ex)
{
    _logger.LogError(ex, "Workflow trigger failed.");
    throw ex;
}
```

Good: rethrow with `throw;`, or wrap with context while keeping the inner exception.

```csharp
catch (Exception ex)
{
    _logger.LogError(ex, "Triggering the form submission workflow failed for '{CorrelationId}'.", correlationId);
    throw;
}

// Or, when the caller needs a domain-level exception:
catch (InvalidOperationException ex)
{
    throw new FormSubmissionException($"Could not process submission '{correlationId}'.", ex);
}
```

### P4. Dereferencing a part that may not be attached

Bad: `As<T>()` returns null when the content type does not have the part, which happens as soon as an administrator removes it from the type definition.

```csharp
public override Task PublishedAsync(PublishContentContext context)
{
    var subtitle = context.ContentItem.As<SubtitlePart>().Text.Trim();
    _logger.LogInformation("Published '{Subtitle}'.", subtitle);
    return Task.CompletedTask;
}
```

Good: use a part handler so the code runs only when the part is present, and treat its fields as optional.

```csharp
public sealed class SubtitlePartHandler : ContentPartHandler<SubtitlePart>
{
    private readonly ILogger _logger;

    public SubtitlePartHandler(ILogger<SubtitlePartHandler> logger)
    {
        _logger = logger;
    }

    public override Task PublishedAsync(PublishContentContext context, SubtitlePart part)
    {
        if (!string.IsNullOrWhiteSpace(part.Text))
        {
            _logger.LogInformation("Published '{Subtitle}'.", part.Text.Trim());
        }

        return Task.CompletedTask;
    }
}
```

### P5. Unchecked lookup result from the content manager

Bad: a stale link or a deleted item turns into a `NullReferenceException` and a 500 response.

```csharp
public async Task<IActionResult> Preview(string contentItemId)
{
    var contentItem = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    var model = await _contentItemDisplayManager.BuildDisplayAsync(contentItem, _updateModelAccessor.ModelUpdater);
    model.Properties["Title"] = contentItem.DisplayText;
    return View(model);
}
```

Good: check the documented null case at the boundary and return the right result.

```csharp
public async Task<IActionResult> Preview(string contentItemId)
{
    if (string.IsNullOrEmpty(contentItemId))
    {
        return BadRequest();
    }

    var contentItem = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    if (contentItem is null)
    {
        return NotFound();
    }

    var model = await _contentItemDisplayManager.BuildDisplayAsync(contentItem, _updateModelAccessor.ModelUpdater);
    return View(model);
}
```

(Whether the user may preview the item is a security question and belongs there.)

### P6. Validation duplicated between driver and controller

Bad: the same rule exists twice; the copies already differ (one trims, one is case-sensitive), so the admin editor and the front-end form accept different values.

```csharp
// In the display driver
if (string.IsNullOrEmpty(model.Code) || model.Code.Length > 20)
{
    context.Updater.ModelState.AddModelError(Prefix, nameof(model.Code), S["The code is invalid."]);
}

// In a front-end controller
var code = input.Code?.Trim().ToUpperInvariant();
if (string.IsNullOrEmpty(code) || code.Length > 16)
{
    ModelState.AddModelError(nameof(input.Code), S["Invalid code."]);
}
```

Good: one service owns the rule and both callers use it, so recipes and APIs can call it too.

```csharp
public sealed class VoucherCodeValidator
{
    public const int MaxLength = 20;

    public static string Normalize(string code)
        => code?.Trim().ToUpperInvariant();

    public static bool IsValid(string normalizedCode)
        => !string.IsNullOrEmpty(normalizedCode) && normalizedCode.Length <= MaxLength;
}

// Driver
var code = VoucherCodeValidator.Normalize(model.Code);
if (!VoucherCodeValidator.IsValid(code))
{
    context.Updater.ModelState.AddModelError(Prefix, nameof(model.Code), S["The code must have between 1 and {0} characters.", VoucherCodeValidator.MaxLength]);
}
```

### P7. Magic strings for identifiers

Bad: the content type and part names are typed by hand in several files; a typo compiles and fails silently.

```csharp
if (contentItem.ContentType == "BlogPost")
{
    var part = contentItem.Content["BlogPostPart"];
    // ...
}

// Elsewhere
var query = _session.Query<ContentItem, ContentItemIndex>(x => x.ContentType == "Blogpost");
```

Good: one constant per identifier, `nameof` for part names.

```csharp
public static class BlogConstants
{
    public const string BlogPostContentType = "BlogPost";
}

if (contentItem.ContentType == BlogConstants.BlogPostContentType)
{
    var part = contentItem.As<BlogPostPart>();
    // ...
}

var query = _session.Query<ContentItem, ContentItemIndex>(x => x.ContentType == BlogConstants.BlogPostContentType);
```

### P8. Display driver that ignores the contract

Bad: no prefix (fields collide with other parts), the update result is ignored, a business rule and a database write live in the driver, and `null` is returned so the editor does not re-render after errors.

```csharp
public class RatingPartDisplayDriver : ContentPartDisplayDriver<RatingPart>
{
    public override async Task<IDisplayResult> UpdateAsync(RatingPart part, UpdatePartEditorContext context)
    {
        var model = new RatingPartViewModel();
        await context.Updater.TryUpdateModelAsync(model, "");

        part.Value = Math.Clamp(model.Value, 0, 5);
        await _session.SaveAsync(new RatingAudit { Value = part.Value });

        return null;
    }
}
```

Good: bind with `Prefix`, validate through `ModelState`, keep side effects in a handler or service, and return `Edit(...)`.

```csharp
internal sealed class RatingPartDisplayDriver : ContentPartDisplayDriver<RatingPart>
{
    internal readonly IStringLocalizer S;

    public RatingPartDisplayDriver(IStringLocalizer<RatingPartDisplayDriver> localizer)
    {
        S = localizer;
    }

    public override IDisplayResult Edit(RatingPart part, BuildPartEditorContext context)
    {
        return Initialize<RatingPartViewModel>(GetEditorShapeType(context), m => m.Value = part.Value);
    }

    public override async Task<IDisplayResult> UpdateAsync(RatingPart part, UpdatePartEditorContext context)
    {
        var model = new RatingPartViewModel();
        await context.Updater.TryUpdateModelAsync(model, Prefix, m => m.Value);

        if (model.Value is < RatingPart.MinValue or > RatingPart.MaxValue)
        {
            context.Updater.ModelState.AddModelError(Prefix, nameof(model.Value), S["The rating must be between {0} and {1}.", RatingPart.MinValue, RatingPart.MaxValue]);
        }
        else
        {
            part.Value = model.Value;
        }

        return Edit(part, context);
    }
}
```

### P9. Hard-coded and concatenated user-facing text

Bad: the messages cannot be translated, and the concatenation fixes the word order.

```csharp
await _notifier.SuccessAsync(new LocalizedHtmlString("Deleted", "The form " + form.Name + " was deleted."));

ModelState.AddModelError("Email", "Email is required");
```

Good: localizer with placeholders; `H` for HTML notifications, `S` for plain text.

```csharp
await _notifier.SuccessAsync(H["The form {0} was deleted.", form.Name]);

ModelState.AddModelError(nameof(model.Email), S["The email address is required."]);
```

Remember that changing localized strings requires regenerating the module's `.pot` template; a stale template is a small but real maintenance issue.

### P10. Editing a released migration step

Bad: a column was added to `CreateAsync` and the existing step was changed in place. New installs get the column; sites that already ran version 1 never do, and the index provider now writes to a column that does not exist for them.

```csharp
public async Task<int> CreateAsync()
{
    await SchemaBuilder.CreateMapIndexTableAsync<EventIndex>(table => table
        .Column<string>("ContentItemId", c => c.WithLength(26))
        .Column<DateTime>("StartUtc")
        .Column<string>("Venue", c => c.WithLength(255))   // added later
    );

    return 1;
}
```

Good: `CreateAsync` builds the latest schema and returns the latest version; an `UpdateFromNAsync` brings existing installations to the same state.

```csharp
public async Task<int> CreateAsync()
{
    await SchemaBuilder.CreateMapIndexTableAsync<EventIndex>(table => table
        .Column<string>("ContentItemId", c => c.WithLength(26))
        .Column<DateTime>("StartUtc")
        .Column<string>("Venue", c => c.WithLength(255))
    );

    // Shortcut the update steps on new installations.
    return 2;
}

public async Task<int> UpdateFrom1Async()
{
    await SchemaBuilder.AlterIndexTableAsync<EventIndex>(table => table
        .AddColumn<string>("Venue", c => c.WithLength(255))
    );

    return 2;
}
```

### P11. Controller with too many responsibilities

Bad: one action runs the query, maps, validates, computes, persists, notifies, and triggers a workflow; nothing is reusable or testable.

```csharp
[HttpPost]
public async Task<IActionResult> Register(RegistrationViewModel model)
{
    var existing = await _session.Query<Registration, RegistrationIndex>(x => x.Email == model.Email).FirstOrDefaultAsync();
    if (existing != null) { ModelState.AddModelError("Email", S["Already registered."]); }
    if (model.Seats < 1 || model.Seats > 10) { ModelState.AddModelError("Seats", S["Invalid seats."]); }
    if (!ModelState.IsValid) { return View(model); }

    var price = model.Seats * 25m;
    if (model.Seats >= 5) { price *= 0.9m; }

    var registration = new Registration { Email = model.Email, Seats = model.Seats, Price = price, CreatedUtc = DateTime.UtcNow };
    await _session.SaveAsync(registration);
    await _workflowManager.TriggerEventAsync("RegistrationCreated", new { registration }, registration.Email);
    await _notifier.SuccessAsync(H["Thank you."]);
    return RedirectToAction(nameof(Index));
}
```

Good: the controller coordinates; a service owns the rules and persistence, and returns a result the controller can map to model state.

```csharp
[HttpPost]
public async Task<IActionResult> Register(RegistrationViewModel model)
{
    if (!ModelState.IsValid)
    {
        return View(model);
    }

    var result = await _registrationService.RegisterAsync(model.Email, model.Seats);
    if (!result.Succeeded)
    {
        foreach (var error in result.Errors)
        {
            ModelState.AddModelError(error.Key, error.Message);
        }

        return View(model);
    }

    await _notifier.SuccessAsync(H["Thank you for registering."]);

    return RedirectToAction(nameof(Index));
}
```

### P12. Hidden time and static dependencies

Bad: `DateTime.Now` uses the server's local time zone and cannot be controlled in a test; the static helper hides a dependency.

```csharp
public bool IsOpen(EventPart part)
{
    var now = DateTime.Now;
    return part.StartUtc <= now && now < part.EndUtc && SiteHelper.Current.IsBookingEnabled;
}
```

Good: inject `IClock` and the settings source, compare in UTC.

```csharp
public sealed class EventScheduleService
{
    private readonly IClock _clock;
    private readonly ISiteService _siteService;

    public EventScheduleService(IClock clock, ISiteService siteService)
    {
        _clock = clock;
        _siteService = siteService;
    }

    public async Task<bool> IsOpenAsync(EventPart part)
    {
        var settings = await _siteService.GetSettingsAsync<BookingSettings>();
        var now = _clock.UtcNow;

        return settings.IsBookingEnabled && part.StartUtc <= now && now < part.EndUtc;
    }
}
```

### P13. Boolean flags and long parameter sets

Bad: the call site `Export(items, true, false, true, null, 50)` cannot be read, and every new option adds a parameter to every caller.

```csharp
public Task<Stream> ExportAsync(IEnumerable<ContentItem> items, bool includeDrafts, bool zip, bool indent, string culture, int batchSize)
```

Good: an options type with named, defaulted members.

```csharp
public sealed class ExportOptions
{
    public bool IncludeDrafts { get; init; }
    public bool Compress { get; init; }
    public bool Indent { get; init; }
    public string Culture { get; init; }
    public int BatchSize { get; init; } = 50;
}

public Task<Stream> ExportAsync(IEnumerable<ContentItem> items, ExportOptions options)

// Call site
await _exporter.ExportAsync(items, new ExportOptions { IncludeDrafts = true, Indent = true });
```

### P14. Dead code left after a refactor

Bad: the cache field is assigned but never read, the helper is unused, the parameter is ignored, and the old path is commented out without explanation. The build already warns about the first three.

```csharp
public sealed class NewsletterService
{
    private readonly IMemoryCache _cache;
    private int _retryCount;

    public NewsletterService(IMemoryCache cache)
    {
        _cache = cache;
    }

    public async Task SendAsync(Newsletter newsletter, bool preview)
    {
        _retryCount = 3;
        await _sender.SendAsync(newsletter);
        // await LegacySendAsync(newsletter);
    }

    private static string BuildSubject(Newsletter n) => n.Title.ToUpperInvariant();
}
```

Good: remove what is not used; if the parameter is part of an interface contract, use it or document why it is ignored.

```csharp
public sealed class NewsletterService
{
    private readonly INewsletterSender _sender;

    public NewsletterService(INewsletterSender sender)
    {
        _sender = sender;
    }

    public Task SendAsync(Newsletter newsletter)
        => _sender.SendAsync(newsletter);
}
```

### P15. Type switch that should be an extension point

Bad: every new provider requires editing a central `switch`, and the strings are repeated in settings, views, and here.

```csharp
public IShippingCalculator GetCalculator(string name)
{
    switch (name)
    {
        case "Flat": return new FlatCalculator();
        case "Weight": return new WeightCalculator();
        case "Free": return new FreeCalculator();
        default: return null;
    }
}
```

Good: for module-local, stateless strategies, register them in the feature's options; resolve by name; make the missing case explicit.

```csharp
public sealed class ShippingOptions
{
    private readonly Dictionary<string, Type> _calculators = new(StringComparer.OrdinalIgnoreCase);

    public IReadOnlyDictionary<string, Type> Calculators => _calculators;

    public ShippingOptions AddCalculator<T>(string name) where T : IShippingCalculator, new()
    {
        _calculators[name] = typeof(T);
        return this;
    }
}

// Startup
services.Configure<ShippingOptions>(o => o
    .AddCalculator<FlatCalculator>(FlatCalculator.Name)
    .AddCalculator<WeightCalculator>(WeightCalculator.Name));
```

If the strategies need injected services or have state, register them in DI instead and select them by a `Name` property. Either choice is fine; a hard-coded `switch` that returns null for unknown names is the problem.

### P16. Inconsistent null contracts between sibling methods

Bad: one method returns null for "nothing found", the other returns an empty array, so callers guess and some crash.

```csharp
public async Task<IEnumerable<Comment>> GetForItemAsync(string contentItemId)
{
    var comments = await _session.Query<Comment, CommentIndex>(x => x.ContentItemId == contentItemId).ListAsync();
    return comments.Any() ? comments : null;
}

public async Task<IEnumerable<Comment>> GetPendingAsync()
    => await _session.Query<Comment, CommentIndex>(x => !x.Approved).ListAsync() ?? [];
```

Good: sequences are never null; a single item uses a clear nullable return or a `Try` pattern named accordingly.

```csharp
public Task<IEnumerable<Comment>> GetForItemAsync(string contentItemId)
    => _session.Query<Comment, CommentIndex>(x => x.ContentItemId == contentItemId).ListAsync();

public Task<Comment> FindByIdAsync(string commentId)  // Returns null when not found.
    => _session.Query<Comment, CommentIndex>(x => x.CommentId == commentId).FirstOrDefaultAsync();
```

(Whether the comment query needs paging is a performance question.)

### P17. Code style that the configuration enforces

Bad: block-scoped namespace, usings inside it, missing braces, missing accessibility modifier, wrong field prefixes, and a non-PascalCase constant. The first four are build warnings; the naming ones are configured conventions (their diagnostic `IDE1006` is silent).

```csharp
namespace OrchardCore.Blog.Services
{
    using OrchardCore.ContentManagement;

    class PostSlugService
    {
        static int counter;
        const int max_length = 80;
        private readonly IContentManager contentManager;

        public string Normalize(string slug)
        {
            if (slug == null) return string.Empty;
            return slug.Length > max_length ? slug.Substring(0, max_length) : slug;
        }
    }
}
```

Good: file-scoped namespace, usings at the top, braces, explicit accessibility, `_camelCase` and `s_camelCase` fields, PascalCase constant, sealed.

```csharp
using OrchardCore.ContentManagement;

namespace OrchardCore.Blog.Services;

internal sealed class PostSlugService
{
    private const int MaxLength = 80;

    private static int s_counter;
    private readonly IContentManager _contentManager;

    public PostSlugService(IContentManager contentManager)
    {
        _contentManager = contentManager;
    }

    public string Normalize(string slug)
    {
        if (slug is null)
        {
            return string.Empty;
        }

        return slug.Length > MaxLength ? slug.Substring(0, MaxLength) : slug;
    }
}
```

Note that the range operator (`slug[..MaxLength]`) is configured as not preferred in this code base, so `Substring` is correct here, not a finding. Report a style cluster like this once per file or once per module, at low severity.

### P18. Settings read without a default

Bad: site settings that were never saved produce default property values; here `PageSize` is zero, and later code divides by it or requests zero items.

```csharp
var settings = (await _siteService.GetSiteSettingsAsync()).As<ForumSettings>();
var pages = (int)Math.Ceiling(total / (double)settings.PageSize);
```

Good: the settings model owns its default, and consumers rely on it.

```csharp
public sealed class ForumSettings
{
    public const int DefaultPageSize = 20;

    public int PageSize { get; set; } = DefaultPageSize;
}

var settings = await _siteService.GetSettingsAsync<ForumSettings>();
var pageSize = settings.PageSize > 0 ? settings.PageSize : ForumSettings.DefaultPageSize;
var pages = (int)Math.Ceiling(total / (double)pageSize);
```

### P19. Workflow activity that hides failure in its outcome

Bad: an exception is caught and the activity still returns the success outcome, so the workflow continues down the "Done" branch with no data.

```csharp
public override async Task<ActivityExecutionResult> ExecuteAsync(WorkflowExecutionContext workflowContext, ActivityContext activityContext)
{
    try
    {
        var response = await _client.PostAsync(Url, content);
        workflowContext.Properties["Response"] = await response.Content.ReadAsStringAsync();
    }
    catch
    {
    }

    return Outcomes("Done");
}
```

Good: declare a failure outcome, log the cause, and route to it.

```csharp
public override IEnumerable<Outcome> GetPossibleOutcomes(WorkflowExecutionContext workflowContext, ActivityContext activityContext)
    => Outcomes(S["Done"], S["Failed"]);

public override async Task<ActivityExecutionResult> ExecuteAsync(WorkflowExecutionContext workflowContext, ActivityContext activityContext)
{
    try
    {
        var response = await _client.PostAsync(Url, content);
        response.EnsureSuccessStatusCode();
        workflowContext.Properties["Response"] = await response.Content.ReadAsStringAsync();

        return Outcomes("Done");
    }
    catch (HttpRequestException ex)
    {
        _logger.LogWarning(ex, "The HTTP call of activity '{ActivityId}' failed.", activityContext.ActivityRecord.ActivityId);

        return Outcomes("Failed");
    }
}
```

### P20. Deployment and recipe steps that drift apart

Bad: the export writes `Items`, while the import reads `Entries` after a rename on one side only. Exported packages import nothing, and no error is reported because a missing JSON property simply deserialises to null, which the loop then skips.

```csharp
// Deployment source
result.Steps.Add(new JsonObject
{
    ["name"] = "FaqEntries",
    ["Items"] = JArray.FromObject(entries),
});

// Recipe step
var model = context.Step.ToObject<FaqStepModel>();   // FaqStepModel has 'Entries'
foreach (var entry in model.Entries ?? [])
{
    await _faqService.SaveAsync(entry);
}
```

Good: one shared model and one constant for the step name, used by both sides, so the compiler keeps them in sync; a test round-trips an export through the import.

```csharp
public sealed class FaqStepModel
{
    public const string StepName = "FaqEntries";

    public FaqEntry[] Entries { get; set; } = [];
}

// Deployment source
result.Steps.Add(new JsonObject
{
    ["name"] = FaqStepModel.StepName,
    [nameof(FaqStepModel.Entries)] = JArray.FromObject(entries),
});

// Recipe step
public FaqStep(IFaqService faqService) : base(FaqStepModel.StepName)
{
    _faqService = faqService;
}
```

## Not a problem

These look like quality issues but are normal in OrchardCore or are matters of taste. Do not report them, or your precision drops.

**Platform idioms that break general rules on purpose**

- **Localizer fields named `S`, `H`, `T`.** Fields such as `internal readonly IStringLocalizer S;` break the `_camelCase` rule deliberately; the translation extraction tooling and every module rely on these names.
- **Several `Startup` classes in one file**, each with a `[Feature]` or `[RequireFeatures]` attribute. This is the standard way to register optional features.
- **Empty or trivial handler overrides returning `Task.CompletedTask`.** Content handler and driver base classes are designed this way; an override that does nothing is unusual but harmless, and a base method that returns a completed task is not dead code.
- **Classes found by convention.** Drivers, handlers, migrations, recipe steps, deployment sources, Liquid filters, shape table providers, permission providers, and admin menus may have no direct references; they are wired up in `Startup` or discovered by name. Shape types and view names are resolved from strings. Verify the registration before calling something dead.
- **Old `UpdateFromNAsync` steps with comments like "can be removed in a later version".** Migration steps must stay as long as some site might upgrade from that version. Commented-out lines in such steps, when explained, are documentation of the schema history.
- **`#pragma warning disable` with a justification comment**, for example around a YesSql expression that cannot use a `StringComparison` overload because it is translated to SQL. The suppression is the intended fix.
- **`ContentItem.Content` dynamic or JSON access** where no typed part exists, such as reading a field from an untyped part in a generic handler. It is weaker typing, not a defect, unless a typed part exists and is ignored.
- **Global catch-and-log in infrastructure.** Handler invokers and background task schedulers deliberately catch exceptions from each handler, log them, and continue, so that one module cannot break all others. Do not report this in module code that relies on it, and do not report a handler for "not catching" its own exceptions when the invoker does.
- **Returning `null` from a driver's `Display` or `Edit` method** to mean "no shape for this context", for example when a setting disables the part in a given display type. Returning `null` is only wrong in `UpdateAsync`, where the editor must be rebuilt.
- **Models without null annotations.** Nullable reference types are enabled only in some OrchardCore projects and most module code has no annotations; the absence of `?` or of `#nullable enable` is not a finding. Judge nulls by API contract and reachable paths.
- **Public settable properties on models and view models.** Serialisation and model binding require them; immutability is not expected here.
- **Static `Permission` fields and static constants classes.** These are the platform pattern for permissions and identifiers and do not affect testability.
- **Index providers with simple mapping code that repeats part properties.** An index is a projection of the document; copying fields into it is its purpose, not duplication.
- **`IShapeFactory`/`Initialize<T>` lambdas that only copy properties.** Mapping parts to view models in a lambda is the driver idiom; it does not need a separate mapper class.
- **Options classes with mutable collections configured in `Startup`.** This is how the options pattern is meant to be used, as long as nothing mutates them after startup.
- **A null check followed by `?.` or `??` in a slightly different style from the rest of the file.** Mixed but equivalent null syntax is taste.
- **Missing XML documentation on internal or private members, or on module-internal classes.** The documentation rule applies to public contracts, chiefly in abstractions projects.

**Style choices that the configuration leaves open**

- `var` versus explicit types, expression-bodied versus block-bodied members, pattern matching versus `as` with a null check, `is null` versus `== null`, object initialisers, collection initialisers, and `new()` target typing are silent or suggestion-level. Do not report them.
- Collection expressions (`[]`) are preferred by the guidelines, but an older `new List<T>()` is not a finding unless you are already reporting something in the same lines.
- Primary constructors are avoided by the guidelines; their absence is correct, and classic constructors with field assignments are the expected form.
- The range and index operators are configured as not preferred; `Substring` and `list[list.Count - 1]` are correct in this code base.
- Ordering of members, blank lines, line length, and comment style are not findings unless they hide a real problem.
- A namespace that does not match the folder structure is set to silent.

**Things that only look duplicated or oversized**

- **Similar Razor markup across editor views** (`ocat-wrapper` rows, validation spans). Views are templates following a mandated admin layout; repeated markup is the convention, not duplication to extract.
- **Parallel classes for parts, settings, view models, and drivers** (`EventPart`, `EventPartSettings`, `EventPartViewModel`, `EventPartSettingsViewModel`, `EventPartDisplayDriver`, `EventPartSettingsDisplayDriver`). This shape is required by the display system; their properties overlap by design.
- **A long `Startup.ConfigureServices`.** Registration code grows with features; length alone is not a responsibility problem.
- **Large migration classes.** They grow one step per version and must keep old steps.
- **Two similar methods that encode different rules** (for example a slug normaliser for URLs and a technical name normaliser for identifiers). Check that the rules are meant to be identical before calling it duplication.
- **Small, deliberate repetition in tests**, where each test is readable on its own.

**Things that are another area's concern**

- A missing permission check, unencoded output, or raw SQL: security.
- A loop issuing one query per item, or a missing cache: performance.
- A fire-and-forget task, `.Result`, or a lock: concurrency.
- A static cache shared between tenant shells or a singleton capturing a scoped service: tenancy.

Report those only in their area. If the same lines also contain a separate, independent quality problem, that one may be reported here.

## Severity

Quality findings are graded by their consequence for users, data, and maintainers, not by how ugly the code looks. When the impact is uncertain, choose the lower level and say what would raise it.

**Critical**

Rare in this area. Use it only when a quality defect, on a normal path, causes loss or corruption of data or makes the application unusable, and the cause is hard to detect.

- A swallowed exception in a migration, recipe, or import that silently skips data or leaves the schema inconsistent on every upgrade, with success reported to the operator.
- A released migration step edited or renumbered so that existing installations can no longer start or never receive a required column, while new installations work.
- An error path that deletes or overwrites stored content or settings because a lookup returned null and the code treated it as "empty, so reset".

**High**

A defect that breaks a feature for many users or on a common path, or that hides failures in a way that will mislead operators.

- An unchecked null on a common path (a part that can be removed from the type, a deleted item, unsaved settings) that turns into a server error for editors or visitors.
- Error handling that reports success while the operation failed (a workflow activity routing to its success outcome, a driver that drops input without a validation error, a recipe step that ignores invalid data).
- Duplicated business rules whose copies already disagree, so the same input is accepted on one path and rejected or stored differently on another.
- A display driver that breaks the editor contract (no prefix, returns null from `UpdateAsync`, ignores model state) so that editing the part fails or corrupts neighbouring fields.

**Medium**

A defect that makes the code fragile or hard to change, or that causes wrong behaviour only in less common cases.

- Exceptions logged without the exception object, or with interpolated messages, in code paths where diagnosis matters.
- Broad catch blocks that also trap programming errors but do log them.
- A class or method with several unrelated responsibilities that blocks testing or reuse (rules only in the driver, so recipe or API paths skip them).
- Magic strings for identifiers repeated across files, where one typo or rename would break the feature without a compile error.
- Hard-coded or concatenated user-facing strings in a localized module.
- Hidden dependencies on `DateTime.Now`, statics, or `new` collaborators in logic that needs tests.
- Inconsistent null contracts between related public methods.
- Null checks in an uncommon path (an optional setting, an admin-only screen) that would crash only in edge cases.

**Low**

A defect that costs a little readability or consistency and has no behavioural effect today.

- Unused private members, unused parameters, unexplained commented-out code, orphaned view model properties.
- Violations of style rules that are enforced as warnings or configured as conventions (namespace form, braces, accessibility modifiers, field prefixes, constant casing, using placement), reported once per file or module.
- Missing `Async` suffix, missing `sealed`, a misleading but harmless name, a stale `.pot` template.
- Boolean flag parameters or long parameter sets on internal methods with few callers.

**Grading rules**

- Raise the level when the code is in a shared abstraction, a base class, or a path that runs for every request or every content item, because the defect multiplies.
- Lower the level when the code is admin-only, behind an optional feature, or already guarded by a check further up that you have verified.
- Do not raise the level because a smell appears many times; report the pattern once, list the locations, and grade it by its worst consequence.
- A finding without a concrete consequence (what breaks, or what change becomes risky) is at most low. A finding that is only taste is not a finding.

# Reference: Async and concurrency correctness

## Scope

This reference covers **async and concurrency correctness**: code that gives wrong results, loses data, crashes the process, hangs, or corrupts shared state when several requests, background runs or servers execute it at the same time, or when asynchronous work is started, awaited, cancelled or abandoned in the wrong way.

It belongs to this area:

- Async method shape: `async void`, async lambdas passed where a synchronous delegate is expected, tasks that are started but never awaited, tasks returned from inside a `using` or `try` block without awaiting them, `ValueTask` misuse.
- Blocking on asynchronous work: `.Result`, `.Wait()`, `.GetAwaiter().GetResult()`, `Task.Run(...).Result`, and the deadlock or thread pool starvation they cause.
- Synchronization primitives: `lock`, `Monitor`, `SemaphoreSlim`, `ReaderWriterLockSlim`, `Interlocked`, `volatile`, and how they are acquired, released, scoped and ordered.
- Shared mutable state: fields of singletons (including tenant singletons and background tasks), static fields, cached objects handed out to many callers, non thread-safe collections used from several threads.
- `ConcurrentDictionary` and other concurrent collections used in a way that is still racy.
- Cancellation: whether `CancellationToken` values are accepted, passed on, observed, and whether cancellation is handled as an expected outcome.
- Cross-process coordination in OrchardCore: `IDistributedLock`, `ILocalLock`, atomic background tasks, and the difference between "safe in one process" and "safe in a web farm".
- Races around caches and invalidation: stampedes, read-modify-write on cached objects, `ISignal` change tokens taken at the wrong moment, cache updated before the database transaction commits.
- Work that runs after the request or after the scope: `ShellScope.AddDeferredTask`, `HttpBackgroundJob.ExecuteAfterEndOfRequestAsync`, `ShellScope.UsingChildScopeAsync`, and fire-and-forget code that keeps using disposed scoped services.
- Lost updates on documents and records written by concurrent requests.

It does **not** belong to this area (report it under the other reference, or mention it only as context):

- **Performance**: sync-over-async that is merely slow but cannot deadlock or starve, missing caching, N+1 database access, allocation and LINQ cost. If blocking on a task can starve the thread pool under load, that is a concurrency finding; if it only adds latency to a cold path, leave it to performance.
- **Tenancy**: a singleton that captures a scoped or tenant-specific service (a lifetime or "captive dependency" problem), static state that leaks data from one tenant to another, cache keys that lack the tenant name. Report here only the *race* aspect (two threads mutating the same field), and leave the *isolation* aspect to tenancy.
- **Security**: authorization, encoding, injection. A race that bypasses an authorization check (check then act on a resource that changes in between) is reported here only if the race itself is the defect; otherwise it is a security finding.
- **Quality**: naming, duplication, dead code, missing logs. Swallowed exceptions are quality, unless what is swallowed is the failure of a fire-and-forget task whose loss changes behaviour (then it is here).

When one defect fits two areas, report it once, in the area that names its root cause, and say in one sentence what the other effect is.

## How to analyse

Work from lifetimes and entry points towards shared state, not file by file.

1. **Map the lifetimes first.** Read every `Startup` class of the module and write down which services are registered with `AddSingleton`, `AddScoped` and `AddTransient`. In OrchardCore a "singleton" registered in a module `Startup` is a *tenant singleton*: one instance per tenant shell, shared by every request and every background run of that tenant. Background tasks (`services.AddSingleton<IBackgroundTask, T>()`) are tenant singletons too. Anything in a field of these classes is shared mutable state until proven otherwise. Also list every `static` field that is not `readonly` or that holds a mutable object.

2. **Find the entry points that run concurrently.** Controllers and minimal API endpoints (many requests at once), display drivers and content handlers (run inside requests, sometimes several times per request), `IBackgroundTask.DoWorkAsync` (runs per tenant on a schedule, and on each server of a farm), workflow activities, event handlers (`IModularTenantEvents`, `IFeatureEventHandler`), deferred tasks, timers, hosted services, and GraphQL resolvers (field resolvers can run in parallel).

3. **For each shared field, ask four questions.** Who writes it? Who reads it? Can a write happen while another thread reads or writes? Is the write a single atomic reference assignment of an immutable object, or a multi-step mutation? Only multi-step mutations of shared objects, unsynchronized non thread-safe collections, and check-then-act sequences are real races.

4. **Trace every `Task`.** Search for `async void`, `Task.Run`, `_ =`, `.ContinueWith`, `.Result`, `.Wait(`, `GetAwaiter().GetResult()`, `Parallel.`, `Task.WhenAll`, `Task.WhenAny`, `new Timer`, `ForEach(async`. For each task, find where it is awaited. A task that is never awaited needs a reason (truly fire-and-forget with its own scope and error handling), otherwise it is a finding.

5. **Trace every lock.** Search for `lock (`, `SemaphoreSlim`, `Monitor.`, `Interlocked.`, `IDistributedLock`, `ILocalLock`, `AcquireLockAsync`, `TryAcquireLockAsync`. For each one check: what does it protect, is every access to the protected state inside it, is it released on every path (exceptions included), is it process-local while the protected resource is shared across servers, and could it be acquired twice on the same flow.

6. **Trace caches.** Search for `IMemoryCache`, `IDistributedCache`, `ISignal`, `GetToken`, `SignalTokenAsync`, `DeferredSignalToken`, `IDocumentManager`, `GetOrCreateImmutableAsync`, `GetOrCreateMutableAsync`, `ConcurrentDictionary`, and private `Dictionary` fields used as caches. For each cache check: is the cached object mutated after it is shared, is the loading idempotent and safe if it runs twice at once, is the invalidation sent after the data is durable, and is the change token obtained before the data is read.

7. **Trace cancellation.** For each async public method, check whether it takes a `CancellationToken` and passes it to the calls it makes (YesSql `ListAsync`, `HttpClient`, file store, `Task.Delay`). In background tasks, check that the token given to `DoWorkAsync` reaches the loops and the I/O. Check that `OperationCanceledException` is not logged as an error, retried, or turned into a partial write.

8. **Think in two dimensions of concurrency.** In-process: many requests on many threads. Cross-process: several servers running the same tenant, each with its own memory cache, its own local locks and its own background service. A design that is correct in-process can be wrong in a farm. Decide which dimension a finding needs and say so.

9. **Confirm before reporting.** Write the interleaving that breaks it: "request A reads X, request B reads X, A writes X+1, B writes X+1, one increment lost". If you cannot write a concrete interleaving with real entry points, lower your confidence or drop the finding. Check the "Not a problem" section before reporting a look-alike.

10. **Report precisely.** Name the file, the member, the shared state, the concurrent callers, the interleaving, the consequence (lost update, duplicate processing, deadlock, crash, stale data, leaked exception) and the minimal fix.

## Checklist

**Async shape**

1. `async void` method that is not an event handler with the `(object sender, EventArgs e)` shape.
   Exceptions from `async void` go to the synchronization context or crash the process, and callers cannot await completion, so ordering and scope lifetime break.
2. Async lambda passed to a parameter typed `Action` or `Action<T>` (`List<T>.ForEach`, `Parallel.ForEach`, `Timer` callbacks, custom callbacks).
   The lambda becomes `async void`: the loop finishes before the work does, exceptions escape, and the work runs concurrently against scoped services.
3. A `Task`-returning call whose result is neither awaited, returned, stored nor explicitly discarded with a comment.
   The work races with the rest of the method, its exceptions are unobserved, and it can outlive the scope whose services it uses.
4. Explicit fire-and-forget (`_ = DoAsync()`, `Task.Run(...)` without await) inside a request that uses services from the request scope.
   When the request ends the scope is disposed; the background work then hits a disposed `ISession`, `DbConnection` or `HttpContext`, often only under load.
5. A method that returns a task directly ("elides" `async`) from inside a `using`, `await using`, `try/finally` or `try/catch` block.
   The resource is disposed, or the `finally` runs, before the returned task completes, and the `catch` never sees its exception.
6. `ValueTask` awaited twice, stored in a field, or read through `.Result` before completion.
   A `ValueTask` may be backed by a pooled source that is reused after the first await, so a second consumption reads someone else's result.
7. A faulted or cancelled task cached and returned forever (`Lazy<Task<T>>`, `static Task<T>` field, `GetOrAdd(key, _ => LoadAsync())`).
   One transient failure becomes permanent until restart; remove the entry on failure or cache the value, not the task.

**Blocking on async**

8. `.Result`, `.Wait()` or `.GetAwaiter().GetResult()` on a request path, inside a lock, inside a loop, or in code called per request.
   Each call blocks a thread pool thread while waiting for another one; under load this starves the pool and the whole server stops responding.
9. `Task.Run(() => SomethingAsync()).Result` used to "avoid deadlocks".
   It still blocks a thread and now uses two; and anything that depends on `HttpContext` or ambient state may behave differently on the pool thread.
10. Blocking on async inside a constructor, a property getter, `Dispose`, a static initializer or a `Lazy<T>` value factory.
    These run at unpredictable times and while other locks may be held (DI container locks, type initializer locks), which turns a slow call into a deadlock.
11. A synchronous public API added on top of an async implementation when every caller could be async.
    The sync wrapper spreads blocking to all callers; only accept it when a framework interface forces a synchronous signature.

**Shared mutable state**

12. Mutable instance fields in a tenant singleton (`Dictionary`, `List`, `HashSet`, counters, "current item" fields, `StringBuilder`).
    All requests of the tenant share them; unsynchronized writes corrupt the collection or mix data between users.
13. Per-call or per-run data stored in a field of a singleton or a background task ("last processed id", "current user", "items to save").
    Two overlapping calls overwrite each other's data; keep per-call data in locals or in a scoped service.
14. Non-`readonly` static fields, or `static readonly` fields holding mutable collections, written after startup.
    Static state is shared by every tenant and every thread of the process.
15. `count++`, `total += x` or `flag = !flag` on a shared field.
    These are read-modify-write sequences; concurrent calls lose updates. Use `Interlocked`, or a lock for multi-field invariants.
16. Check-then-act on shared state outside a lock (`if (!_map.ContainsKey(k)) _map.Add(k, v)`, `if (_instance == null) _instance = ...` with a non idempotent constructor).
    Another thread can act between the check and the act; the result is a duplicate key exception, double initialization or lost data.
17. Hand-written double-checked locking without `volatile` or `Volatile.Read`, or that publishes the object before it is fully populated.
    Readers can observe a reference to a partly built object; use `Lazy<T>` or `LazyInitializer.EnsureInitialized`.
18. A shared collection enumerated on one thread while another thread adds or removes items.
    `List<T>` and `Dictionary<TKey,TValue>` throw "collection was modified" or, worse, return garbage or loop forever on concurrent writes.
19. Objects returned from a shared cache and then modified by the caller (adding to a cached list, setting a property on a cached settings object).
    Every other request sees the change mid-flight; the cache now holds data from one request mixed with another's.
20. A non thread-safe object shared through a singleton: YesSql `ISession`, `DbConnection`, `DbContext`, `HttpContext`, `JsonSerializerOptions` mutated after first use, `XmlDocument`, `Random` instance (use `Random.Shared`).
    These types document that instance members are not safe for concurrent use.

**ConcurrentDictionary and concurrent collections**

21. `GetOrAdd` or `AddOrUpdate` with a value factory that has side effects, is expensive, or must run once.
    The factory can run several times for the same key under contention, only one result is kept; wrap the value in `Lazy<T>` when it must run once.
22. `ContainsKey` or `TryGetValue` followed by `TryAdd`, indexer set or `TryRemove` as two separate steps when the decision depends on the first read.
    Each call is atomic, the pair is not; use the single-call API (`GetOrAdd`, `AddOrUpdate`, `TryUpdate`, `TryRemove(KeyValuePair)`).
23. Return value of `TryAdd`, `TryRemove` or `TryUpdate` ignored when the logic assumes success.
    The call can fail because another thread got there first; the code then works with a value that is not the stored one.
24. Values of a concurrent dictionary that are themselves mutable and non thread-safe (`ConcurrentDictionary<string, List<T>>`).
    The dictionary protects its slots, not the objects in them; two threads appending to the same list still race.
25. Keys derived from unbounded input (user text, query strings, content ids) in a process-lifetime dictionary with no eviction.
    The dictionary grows forever; under concurrency this is also a memory exhaustion vector. Prefer `IMemoryCache` with size or expiration.
26. Code that treats `Count`, `Keys`, `Values` or an enumeration of a concurrent collection as a consistent snapshot used for a decision.
    The data can change right after it is read; decisions based on it are racy.

**Locks and synchronization**

27. `SemaphoreSlim.WaitAsync` or `Monitor.Enter` without a `try/finally` that releases on every path.
    An exception leaves the lock held, and every later caller waits forever.
28. `WaitAsync(timeout)` or `Wait(timeout)` whose `bool` result is ignored, or `Release` called even when the wait timed out.
    The code enters the critical section without the lock, or over-releases a semaphore and lets two callers in later.
29. `lock (this)`, `lock (typeof(T))`, `lock` on a string, on a public field, or on a boxed value or a `new object()` created per call.
    Outside code can take the same lock and deadlock you; a per-call or boxed object protects nothing.
30. Lock that protects only part of the accesses to a field (writes under lock, reads or other writes outside it).
    A lock only helps if every access to the protected state goes through it.
31. A lock (any kind) held across slow I/O, an HTTP call, `IContentManager` operations or user callbacks.
    Throughput collapses to one caller at a time and any callback that takes another lock can deadlock.
32. Two or more locks acquired in different orders on different paths, or the same non-reentrant lock acquired again on the same flow (nested `SemaphoreSlim`, nested `IDistributedLock` with the same key).
    Inconsistent order deadlocks two flows; re-acquiring a non-reentrant lock deadlocks one flow with itself.
33. `lock` used to protect state that lives outside the process (database rows, a shared file store, a distributed cache, an external API quota).
    A process-local lock does nothing when two servers run the same code; use `IDistributedLock` or database-level concurrency.

**IDistributedLock and background tasks**

34. `TryAcquireLockAsync` whose `locked` result is ignored, or whose `locker` is not disposed (`await using` or `using`) on every path.
    The protected work runs without the lock, or the lock stays held until its expiration and blocks everyone else.
35. Lock expiration shorter than the realistic duration of the protected work, or `null` expiration (meaning no expiry) on a lock that may be orphaned.
    A too-short expiration lets a second holder in while the first is still working; no expiration can block a key forever after a crash on a distributed store.
36. `AcquireLockAsync` (waits indefinitely) on a request path, or a long `TryAcquireLockAsync` timeout in a request.
    A slow holder turns into request pile-up; prefer a short timeout and a clear "busy, try later" outcome.
37. Lock key too broad (one global key for all items, serializing unrelated work) or too narrow (a key that differs between two flows that touch the same data).
    Too broad hurts throughput and invites re-entrancy deadlocks; too narrow does not exclude the conflicting flow.
38. Background task that must not run on two servers at once but has no `LockTimeout` and `LockExpiration` in its `[BackgroundTask]` attribute (or equivalent settings).
    Without them each server runs the task in parallel; the lock is also ignored when no distributed lock feature is enabled, so the task itself must be idempotent.
39. Background task work that is not idempotent (sends emails, increments counters, creates items) and has no "claim" step that marks an item as being processed in the same transaction that reads it.
    Overlapping runs, retries and multiple servers process the same item twice.
40. Background task (a tenant singleton) that keeps scoped services, an `ISession` or per-run data in fields, or that ignores the `IServiceProvider` passed to `DoWorkAsync`.
    The service provider passed to each run is a fresh scope; fields carry state across runs and across overlapping executions. A captured scoped service is a lifetime defect reported under tenancy; report here the per-run state shared between runs.

**Scopes and deferred work**

41. Work that must happen after the current transaction commits (sending a notification, indexing, signalling a cache) done inline instead of through `ShellScope.AddDeferredTask`, `ShellScope.AddDeferredSignal` or `ISignal.DeferredSignalToken`.
    If the transaction later fails, the side effect already happened; if it succeeds, other nodes may react before the data is visible.
42. Deferred tasks or `HttpBackgroundJob` jobs that capture services, entities or the `HttpContext` from the outer request instead of resolving them from the `ShellScope` argument.
    Deferred work runs in a new scope after the original one is disposed; captured objects are dead or belong to another unit of work.
43. Parallel async operations (`Task.WhenAll`, `Parallel.ForEachAsync`) that share one scoped service such as `ISession`, `IContentManager` or a `DbContext`.
    These services are not safe for concurrent use within one scope; run them sequentially or give each branch its own scope.

**Caches and invalidation**

44. Cache populate path (`IMemoryCache.GetOrCreate(Async)`, `TryGetValue` then `Set`) whose factory is expensive or has side effects, on a hot key.
    These APIs do not stop concurrent factories for the same key; a cold or expired hot key triggers a stampede of identical loads. Report it here when the duplicate factories have side effects or corrupt state; a stampede whose only effect is load belongs to performance.
45. Change token (`ISignal.GetToken`) obtained after the data it guards was read.
    A signal sent between the read and the token creation is missed, and the stale value stays cached until the next signal.
46. Cache entry updated, or `SignalTokenAsync` called, before the database session is committed.
    A concurrent reader reloads the old data from the database and caches it again, or the commit fails and the cache now holds data that does not exist.
47. Process memory cache used for data that other servers can change, with no signal, distributed cache or document identifier check behind it.
    Each server serves its own stale copy; only `IDocumentManager` style caching (shared identifier check) or a distributed signal keeps them in sync.
48. Read-modify-write on a document or record without optimistic concurrency, for example loading with `GetOrCreateImmutableAsync` and then updating, or YesSql saves without a version check on data edited by several users.
    The immutable instance is shared and possibly stale; concurrent updates silently overwrite each other.

**Cancellation**

49. Public async method that does I/O but accepts no `CancellationToken`, or accepts one and does not pass it to the inner calls, or loops without checking it.
    Aborted requests and shutting-down background tasks keep working, holding connections and locks.
50. `OperationCanceledException` caught by a general `catch (Exception)` and logged as an error, retried, or followed by a write; or a `CancellationTokenSource` (especially a linked one) not disposed.
    Cancellation is a normal outcome; treating it as failure causes retry storms or half-written state, and undisposed linked sources leak registrations.

## Patterns in OrchardCore and .NET

### 1. async void

Bad:

```csharp
public class BlogPostNotifier
{
    public async void NotifySubscribers(ContentItem post)
    {
        var subscribers = await _subscriberStore.GetForBlogAsync(post.ContentItemId);
        foreach (var s in subscribers)
        {
            await _emailService.SendAsync(s.Email, "New post", post.DisplayText);
        }
    }
}
```

The caller cannot await it, an SMTP failure is raised on the thread pool and can terminate the process, and the method keeps using scoped services after the request scope is gone.

Good:

```csharp
public async Task NotifySubscribersAsync(ContentItem post, CancellationToken cancellationToken)
{
    var subscribers = await _subscriberStore.GetForBlogAsync(post.ContentItemId, cancellationToken);
    foreach (var s in subscribers)
    {
        await _emailService.SendAsync(s.Email, "New post", post.DisplayText);
    }
}
```

### 2. Async lambda passed as Action

Bad:

```csharp
var items = await _session.Query<ContentItem, ContentItemIndex>(x => x.ContentType == "FormSubmission").ListAsync();
items.ToList().ForEach(async item =>
{
    item.Alter<FormSubmissionPart>(p => p.Processed = true);
    await _contentManager.UpdateAsync(item);
});
await _session.SaveChangesAsync();
```

`List<T>.ForEach` takes an `Action<T>`, so every lambda is `async void`. `SaveChangesAsync` runs while updates are still in flight, and several `UpdateAsync` calls hit the same session at the same time.

Good:

```csharp
foreach (var item in items)
{
    item.Alter<FormSubmissionPart>(p => p.Processed = true);
    await _contentManager.UpdateAsync(item);
}
await _session.SaveChangesAsync();
```

### 3. Fire-and-forget that uses the request scope

Bad:

```csharp
public async Task<IActionResult> Publish(string contentItemId)
{
    var item = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    await _contentManager.PublishAsync(item);

    // Do not make the user wait for the search index.
    _ = Task.Run(() => _indexingService.IndexAsync(item));

    return RedirectToAction(nameof(Index));
}
```

The task runs after the response, when the request scope (and its `ISession`) is disposed. It also runs before the publish transaction commits, so it may index data that is then rolled back.

Good:

```csharp
public async Task<IActionResult> Publish(string contentItemId)
{
    var item = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    await _contentManager.PublishAsync(item);

    var id = item.ContentItemId;
    ShellScope.AddDeferredTask(async scope =>
    {
        // Runs in a fresh scope once the current one has completed and committed.
        var indexing = scope.ServiceProvider.GetRequiredService<IBlogIndexingService>();
        await indexing.IndexAsync(id);
    });

    return RedirectToAction(nameof(Index));
}
```

When the work must happen after the HTTP response with the same user, `HttpBackgroundJob.ExecuteAfterEndOfRequestAsync("blog-index", async scope => { ... })` creates its own isolated child scope; resolve everything from its `scope` argument.

### 4. Blocking on async in per-request code

Bad:

```csharp
public class BlogSettingsFilter : IAsyncResultFilter
{
    public Task OnResultExecutionAsync(ResultExecutingContext context, ResultExecutionDelegate next)
    {
        var settings = _siteService.GetSettingsAsync<BlogSettings>().Result;
        context.HttpContext.Items["PostsPerPage"] = settings.PostsPerPage;
        return next();
    }
}
```

The filter runs on every request and blocks a pool thread for a database or cache call. Under load, enough blocked threads starve the pool.

Good:

```csharp
public async Task OnResultExecutionAsync(ResultExecutingContext context, ResultExecutionDelegate next)
{
    var settings = await _siteService.GetSettingsAsync<BlogSettings>();
    context.HttpContext.Items["PostsPerPage"] = settings.PostsPerPage;
    await next();
}
```

### 5. Returning a task from inside a using block

Bad:

```csharp
public Task<string> ReadExportAsync(string path)
{
    using var stream = File.OpenRead(path);
    using var reader = new StreamReader(stream);
    return reader.ReadToEndAsync(); // reader is disposed when the method returns, before the read completes
}
```

Good:

```csharp
public async Task<string> ReadExportAsync(string path, CancellationToken cancellationToken)
{
    await using var stream = File.OpenRead(path);
    using var reader = new StreamReader(stream);
    return await reader.ReadToEndAsync(cancellationToken);
}
```

### 6. Mutable collection in a tenant singleton

Bad:

```csharp
// services.AddSingleton<IFormDefinitionCache, FormDefinitionCache>();
public sealed class FormDefinitionCache : IFormDefinitionCache
{
    private readonly Dictionary<string, FormDefinition> _forms = new();

    public FormDefinition Get(string name)
    {
        if (!_forms.TryGetValue(name, out var form))
        {
            form = Build(name);
            _forms[name] = form; // concurrent writes can corrupt the dictionary
        }

        return form;
    }
}
```

Good (immutable copy-on-write when reads dominate and the set is small):

```csharp
public sealed class FormDefinitionCache : IFormDefinitionCache
{
    private ImmutableDictionary<string, FormDefinition> _forms = ImmutableDictionary<string, FormDefinition>.Empty;

    public FormDefinition Get(string name)
        => ImmutableInterlocked.GetOrAdd(ref _forms, name, static n => Build(n));
}
```

A `ConcurrentDictionary<string, FormDefinition>` with `GetOrAdd` is also fine when `Build` is cheap and free of side effects.

### 7. ConcurrentDictionary factory that must run once

Bad:

```csharp
private readonly ConcurrentDictionary<string, WorkflowCompiledScript> _scripts = new();

public WorkflowCompiledScript GetScript(string source)
    => _scripts.GetOrAdd(source, s =>
    {
        _logger.LogInformation("Compiling workflow script");
        _metrics.ScriptsCompiled++;     // side effect, may happen twice
        return _compiler.Compile(s);    // expensive, may run on several threads at once
    });
```

Good:

```csharp
private readonly ConcurrentDictionary<string, Lazy<WorkflowCompiledScript>> _scripts = new();

public WorkflowCompiledScript GetScript(string source)
    => _scripts.GetOrAdd(
        source,
        s => new Lazy<WorkflowCompiledScript>(() => _compiler.Compile(s), LazyThreadSafetyMode.ExecutionAndPublication))
       .Value;
```

Several `Lazy` wrappers may still be created, but only the stored one has its `Value` evaluated, so compilation runs once per key.

### 8. Check-then-act on a concurrent dictionary

Bad:

```csharp
if (!_activeExports.ContainsKey(userId))
{
    _activeExports[userId] = exportId;  // two requests from the same user both pass the check
    await RunExportAsync(userId, exportId);
    _activeExports.TryRemove(userId, out _);
}
```

Good:

```csharp
if (!_activeExports.TryAdd(userId, exportId))
{
    return Conflict("An export is already running.");
}

try
{
    await RunExportAsync(userId, exportId);
}
finally
{
    // Remove only our own entry, not one added later by another flow.
    _activeExports.TryRemove(new KeyValuePair<string, string>(userId, exportId));
}
```

This still only guards one server; see pattern 11 for a farm.

### 9. Caching a task, including its failure

Bad:

```csharp
private readonly ConcurrentDictionary<string, Task<FeedResult>> _feeds = new();

public Task<FeedResult> GetFeedAsync(string url)
    => _feeds.GetOrAdd(url, u => _httpClient.GetFromJsonAsync<FeedResult>(u));
```

If the first call times out, the faulted task is cached and every later caller gets the same exception until restart. The entry also never expires.

Good:

```csharp
public async Task<FeedResult> GetFeedAsync(string url)
{
    var lazy = _feeds.GetOrAdd(url, u => new Lazy<Task<FeedResult>>(() => _httpClient.GetFromJsonAsync<FeedResult>(u)));

    try
    {
        return await lazy.Value;
    }
    catch
    {
        // Let the next caller retry instead of reusing the failure.
        _feeds.TryRemove(new KeyValuePair<string, Lazy<Task<FeedResult>>>(url, lazy));
        throw;
    }
}
```

For anything that should expire, prefer `IMemoryCache` with an absolute expiration over a hand-made dictionary.

### 10. SemaphoreSlim misuse

Bad:

```csharp
private readonly SemaphoreSlim _gate = new(1, 1);

public async Task RebuildAsync()
{
    await _gate.WaitAsync(TimeSpan.FromSeconds(5)); // result ignored: may continue without the gate
    await DoRebuildAsync();                         // an exception here leaves the gate closed forever
    _gate.Release();                                // may over-release after a timeout
}
```

Good:

```csharp
public async Task<bool> TryRebuildAsync(CancellationToken cancellationToken)
{
    if (!await _gate.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken))
    {
        return false;
    }

    try
    {
        await DoRebuildAsync(cancellationToken);
        return true;
    }
    finally
    {
        _gate.Release();
    }
}
```

`SemaphoreSlim` is not reentrant: if `DoRebuildAsync` can call `TryRebuildAsync` again, the flow waits for itself.

### 11. Process-local lock guarding shared data

Bad:

```csharp
private static readonly object _sync = new();

public async Task<string> NextInvoiceNumberAsync()
{
    lock (_sync) // does not compile with await inside; developers then drop the await or use .Result
    {
        var counter = _session.Query<InvoiceCounter>().FirstOrDefaultAsync().Result;
        counter.Value++;
        _session.SaveAsync(counter).GetAwaiter().GetResult();
        return counter.Value.ToString();
    }
}
```

The lock blocks threads, holds them across database I/O, and protects nothing on a second server.

Good:

```csharp
public async Task<string> NextInvoiceNumberAsync()
{
    var (locker, locked) = await _distributedLock.TryAcquireLockAsync(
        "INVOICE_COUNTER_LOCK",
        timeout: TimeSpan.FromSeconds(10),
        expiration: TimeSpan.FromSeconds(30));

    if (!locked)
    {
        throw new InvalidOperationException("Could not reserve an invoice number, try again.");
    }

    await using (locker)
    {
        var counter = await _session.Query<InvoiceCounter>().FirstOrDefaultAsync() ?? new InvoiceCounter();
        counter.Value++;
        await _session.SaveAsync(counter);
        await _session.SaveChangesAsync(); // commit while still holding the lock
        return counter.Value.ToString();
    }
}
```

`IDistributedLock` keys are scoped to the current tenant. Without a distributed lock feature (for example Redis Lock) the registered implementation is `LocalLock`, which only excludes callers in the same process; the code is still correct, it just gains farm safety when a distributed implementation is enabled. Where the store supports it, a unique index or an optimistic concurrency check is often simpler than a lock.

### 12. Distributed lock released too early or held too long

Bad:

```csharp
var (locker, locked) = await _distributedLock.TryAcquireLockAsync("USERS_SYNC", TimeSpan.Zero, TimeSpan.FromSeconds(10));
// 'locked' not checked
await SyncAllUsersAsync(); // routinely takes several minutes: the lock expires and a second run starts
locker?.Dispose();          // skipped if SyncAllUsersAsync throws
```

Good:

```csharp
var (locker, locked) = await _distributedLock.TryAcquireLockAsync(
    "USERS_SYNC_LOCK",
    timeout: TimeSpan.Zero,
    expiration: TimeSpan.FromMinutes(30)); // above the longest expected run

if (!locked)
{
    _logger.LogDebug("User sync already running elsewhere, skipping.");
    return;
}

await using (locker)
{
    await SyncAllUsersAsync(cancellationToken);
}
```

### 13. Background task state and atomicity

Bad:

```csharp
[BackgroundTask(Schedule = "*/5 * * * *", Description = "Sends pending form notifications.")]
public sealed class FormNotificationTask : IBackgroundTask
{
    private readonly List<FormSubmission> _pending = new(); // tenant singleton field
    private ISession _session;

    public async Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken)
    {
        _session ??= serviceProvider.GetRequiredService<ISession>(); // keeps the first run's session forever
        _pending.AddRange(await _session.Query<FormSubmission, FormSubmissionIndex>(x => !x.Notified).ListAsync());

        foreach (var s in _pending)
        {
            await _sender.SendAsync(s);
        }
    }
}
```

The list grows across runs and resends old items, the session belongs to a disposed scope after the first run, and on two servers the same submission is sent twice.

Good:

```csharp
[BackgroundTask(
    Schedule = "*/5 * * * *",
    Description = "Sends pending form notifications.",
    LockTimeout = 1_000,
    LockExpiration = 600_000)]
public sealed class FormNotificationTask : IBackgroundTask
{
    public async Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken)
    {
        var session = serviceProvider.GetRequiredService<ISession>();
        var sender = serviceProvider.GetRequiredService<IFormNotificationSender>();

        var pending = await session
            .Query<FormSubmission, FormSubmissionIndex>(x => !x.Notified)
            .Take(100)
            .ListAsync(cancellationToken);

        foreach (var submission in pending)
        {
            cancellationToken.ThrowIfCancellationRequested();

            submission.Notified = true;            // claim first, in the same unit of work
            await session.SaveAsync(submission);
            await sender.SendAsync(submission);
        }
    }
}
```

The lock settings only take effect when a distributed lock feature is enabled; the claim flag keeps the task safe when it is not.

### 14. Cache stampede and mutation of cached objects

Bad:

```csharp
public async Task<List<MenuEntry>> GetMenuAsync()
{
    var menu = await _memoryCache.GetOrCreateAsync("BlogMenu", async entry =>
    {
        entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5);
        return await BuildMenuFromDatabaseAsync(); // hundreds of concurrent requests may all run this on expiry
    });

    menu.Add(new MenuEntry("Today")); // mutates the shared cached list for every request
    return menu;
}
```

Good:

```csharp
private readonly SemaphoreSlim _buildGate = new(1, 1);

public async Task<IReadOnlyList<MenuEntry>> GetMenuAsync()
{
    if (_memoryCache.TryGetValue("BlogMenu", out IReadOnlyList<MenuEntry> menu))
    {
        return menu;
    }

    await _buildGate.WaitAsync();
    try
    {
        // Re-check: another caller may have filled the cache while we waited.
        if (!_memoryCache.TryGetValue("BlogMenu", out menu))
        {
            menu = (await BuildMenuFromDatabaseAsync()).AsReadOnly();
            _memoryCache.Set("BlogMenu", menu, TimeSpan.FromMinutes(5));
        }
    }
    finally
    {
        _buildGate.Release();
    }

    return menu;
}

// Callers that need extra entries copy first:
var entries = new List<MenuEntry>(await GetMenuAsync()) { new MenuEntry("Today") };
```

A single gate is fine for one hot key; for many keys use per-key gates or `Lazy<Task<T>>` values. The gate service must be a singleton for the gate to be shared.

### 15. Signal and change token ordering

Bad:

```csharp
// Reader
public async Task<BlogStats> GetStatsAsync()
{
    if (!_memoryCache.TryGetValue(StatsKey, out BlogStats stats))
    {
        stats = await ComputeStatsAsync();
        // Token taken after the read: a signal sent during ComputeStatsAsync is missed.
        _memoryCache.Set(StatsKey, stats, _signal.GetToken(StatsSignal));
    }

    return stats;
}

// Writer
public async Task AddPostAsync(ContentItem post)
{
    await _contentManager.CreateAsync(post, VersionOptions.Published);
    await _signal.SignalTokenAsync(StatsSignal); // before commit: readers recompute from old data and cache it
}
```

Good:

```csharp
public async Task<BlogStats> GetStatsAsync()
{
    if (!_memoryCache.TryGetValue(StatsKey, out BlogStats stats))
    {
        var token = _signal.GetToken(StatsSignal); // take the token first
        stats = await ComputeStatsAsync();
        _memoryCache.Set(StatsKey, stats, token);
    }

    return stats;
}

public async Task AddPostAsync(ContentItem post)
{
    await _contentManager.CreateAsync(post, VersionOptions.Published);
    _signal.DeferredSignalToken(StatsSignal); // sent when the shell scope completes, after the session is committed
}
```

`ISignal` is a tenant singleton backed by process memory; on its own it does not reach other servers unless a distributed implementation or a shared identifier check sits behind the cached data.

### 16. Lost update on a shared document

Bad:

```csharp
public async Task AddAllowedDomainAsync(string domain)
{
    var doc = await _documentManager.GetOrCreateImmutableAsync(); // shared cached instance
    doc.AllowedDomains.Add(domain);                              // mutates the cache for everyone
    await _documentManager.UpdateAsync(doc);                     // may write a stale snapshot over another update
}
```

Good:

```csharp
public async Task AddAllowedDomainAsync(string domain)
{
    var doc = await _documentManager.GetOrCreateMutableAsync(); // fresh copy loaded from the store
    if (!doc.AllowedDomains.Contains(domain))
    {
        doc.AllowedDomains.Add(domain);
        await _documentManager.UpdateAsync(doc);
    }
}
```

`GetOrCreateImmutableAsync` is for reading and sharing; any update path must start from `GetOrCreateMutableAsync`. For records edited concurrently by users, enable YesSql's optimistic concurrency check on save (and handle its concurrency exception) or compare a version field before writing.

### 17. Parallel work on one scoped session

Bad:

```csharp
var tasks = contentItemIds.Select(id => _contentManager.GetAsync(id));
var items = await Task.WhenAll(tasks); // concurrent use of the same ISession and DbConnection
```

Good:

```csharp
// Batch API: one database round trip, no concurrency inside the scope.
var items = await _contentManager.GetAsync(contentItemIds);
```

When independent work really must run in parallel, give each branch its own scope (`ShellScope.UsingChildScopeAsync` or a new `IServiceScope`) and do not share entities between branches.

### 18. Counters and double-checked initialization

Bad:

```csharp
private int _requests;
private static ExpensiveClient _client;

public void Track() => _requests++;

public ExpensiveClient GetClient()
{
    if (_client == null)
    {
        _client = new ExpensiveClient();
        _client.Configure(_options); // other threads can see _client before Configure finishes
    }

    return _client;
}
```

Good:

```csharp
private int _requests;
private readonly Lazy<ExpensiveClient> _client;

public MyService(IOptions<ClientOptions> options)
{
    _client = new Lazy<ExpensiveClient>(() =>
    {
        var client = new ExpensiveClient();
        client.Configure(options.Value);
        return client;
    });
}

public void Track() => Interlocked.Increment(ref _requests);

public ExpensiveClient GetClient() => _client.Value;
```

### 19. Cancellation handling

Bad:

```csharp
public async Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken)
{
    while (true)
    {
        try
        {
            var batch = await LoadBatchAsync(CancellationToken.None);
            if (batch.Count == 0) break;
            await ProcessAsync(batch);
            await Task.Delay(1000);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Batch failed, retrying.");
        }
    }
}
```

Shutdown cannot stop the loop, cancellation is logged as an error and retried, and `Task.Delay` ignores the token.

Good:

```csharp
public async Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken)
{
    while (!cancellationToken.IsCancellationRequested)
    {
        try
        {
            var batch = await LoadBatchAsync(cancellationToken);
            if (batch.Count == 0)
            {
                break;
            }

            await ProcessAsync(batch, cancellationToken);
            await Task.Delay(TimeSpan.FromSeconds(1), cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            break; // normal shutdown
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Batch failed.");
            break; // the next scheduled run will try again
        }
    }
}
```

When a timeout is combined with an incoming token, dispose the linked source:

```csharp
using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
cts.CancelAfter(TimeSpan.FromSeconds(30));
await _client.PostAsync(url, content, cts.Token);
```

### 20. Timer callbacks that overlap

Bad:

```csharp
public sealed class UserPresenceRefresher : IHostedService, IDisposable
{
    private Timer _timer;

    public Task StartAsync(CancellationToken cancellationToken)
    {
        // The callback is async void, and a new tick fires every 10 seconds even if the
        // previous refresh is still running, so refreshes overlap and race on _presence.
        _timer = new Timer(async _ => await RefreshAsync(), null, TimeSpan.Zero, TimeSpan.FromSeconds(10));
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        _timer?.Change(Timeout.Infinite, 0);
        return Task.CompletedTask; // does not wait for a refresh in progress
    }

    public void Dispose() => _timer?.Dispose();
}
```

Good:

```csharp
public sealed class UserPresenceRefresher : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(10));

        // One refresh at a time: the next tick is awaited only after the previous run completes.
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await RefreshAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Presence refresh failed.");
            }
        }
    }
}
```

In OrchardCore, scheduled per-tenant work normally belongs in an `IBackgroundTask`, which the background service already runs one at a time per task, with the tenant scope, the cancellation token on shutdown and optional atomic locking. A hand-rolled timer in a module is itself worth a second look: it lives outside the tenant lifecycle unless it is disposed when the shell is released. Note also that a hosted service registered in a module `Startup` is never started by the host (see the tenancy reference).

## Not a problem

Check these before reporting; they look like defects but are fine (or belong elsewhere).

- **`ConfigureAwait(false)` or its absence.** ASP.NET Core has no synchronization context, so omitting it does not deadlock and adding it does not change behaviour in application code. Do not report either way.
- **Blocking inside a framework interface that is synchronous by contract**, when the call runs rarely: `IConfigureOptions<T>.Configure` or `IPostConfigureOptions<T>.PostConfigure` reading tenant settings with `.GetAwaiter().GetResult()` (options are built once per tenant and cached), a synchronous routing address scheme, a scripting method provider whose delegate signature is synchronous. OrchardCore uses this pattern in many modules. Report only if the same blocking call is reachable on every request, inside a lock, or in a loop.
- **`.Result` or `.GetAwaiter().GetResult()` on a task that is known to be completed**, for example after `await Task.WhenAll(tasks)` or after checking `task.IsCompletedSuccessfully`. No blocking happens.
- **Eliding `async` (returning the task directly) when there is no `using`, `try` or code after the call.** `public Task SaveAsync(Blog b) => _store.SaveAsync(b);` is correct and slightly cheaper.
- **`async void` event handlers** with the `(object sender, EventArgs e)` shape required by an event, as long as the body catches its own exceptions. This is the one accepted use.
- **`_ = SomethingAsync()` used deliberately with its own scope and error handling**, such as `HttpBackgroundJob.ExecuteAfterEndOfRequestAsync`, which internally starts an isolated child scope, tracks it and logs its failures. Fire-and-forget is a finding only when it borrows the caller's scope or loses exceptions that matter.
- **`ShellScope.AddDeferredTask`, `ShellScope.AddDeferredSignal`, `ISignal.DeferredSignalToken`, `ShellScope.RegisterBeforeDispose`.** They are the correct way to run work after the scope; they are not "unawaited tasks".
- **Fields of a singleton that are assigned only in the constructor** (injected services, options values, `readonly` immutable data). Shared read-only state needs no lock.
- **Atomic replacement of an immutable object**: `_snapshot = newImmutableSnapshot;` with readers that take one local copy of the reference. Reference assignment is atomic; at worst a reader sees the previous snapshot. Use `Volatile.Write` or `Interlocked.Exchange` only if visibility timing matters.
- **Benign idempotent lazy initialization** without a lock, when building the value twice is harmless, the object is fully built before it is assigned, and both results are equivalent (for example a computed immutable lookup table). It wastes a little work but is correct.
- **`ConcurrentDictionary.GetOrAdd` with a cheap, pure factory**, such as creating a key string, a `SemaphoreSlim` that is never disposed, or parsing a value. Running it twice discards one result and is harmless. The double-run concern applies only to expensive or side-effecting factories.
- **Enumerating a `ConcurrentDictionary`** while other threads write. It is safe (no exception); it just may not reflect a single moment. A finding only if a decision requires a consistent snapshot.
- **Scoped services with mutable fields** (`ISession`, `IContentManager` caches, per-request "notifier" collections, `IUpdateModelAccessor`). A scope belongs to one request or one background run, which processes sequentially. They are not shared unless someone captures them in a singleton or runs parallel tasks within the scope.
- **Tenant singletons in OrchardCore that look like caches but are designed for it**: `ISignal`, `IDocumentManager` with its shared identifier check, `IMemoryCache`, `IDistributedCache`, `IShellHost`, `IClock`, `ILocalClock` resolution helpers. They are thread safe.
- **`LocalLock` being used when no distributed lock is enabled.** This is by design: `IDistributedLock` resolves to a process-local implementation on single-server setups. Code that calls `IDistributedLock` is correct; the farm protection arrives when a distributed implementation such as Redis Lock is enabled. Do not report "the lock is not really distributed".
- **Background task without lock settings, when its work is idempotent or naturally per server** (for example cleaning a local temporary folder, refreshing a local cache, pruning items selected by a date range where a second delete is a no-op). Each server running it is intended.
- **`TryAcquireBackgroundTaskLockAsync` returning `(null, true)`.** It means the task is not atomic or there is no distributed lock; disposing a `null` locker through `using` or `await using` is a no-op.
- **Sequential awaits in a loop over a scoped session.** This is correct concurrency-wise (it may be a performance topic, which belongs to the performance reference).
- **`Task.WhenAll` over operations that do not share a scoped service**, such as several `HttpClient` calls, independent file reads, or work that creates its own scopes.
- **`lock` around purely in-memory, short, synchronous work** (updating two fields together, swapping a reference). It is the simplest correct tool there; prefer it over a semaphore when no `await` is inside.
- **Missing `CancellationToken` on cheap in-memory methods** or on methods that only compose a few quick calls. Cancellation matters for I/O, loops and waits.
- **`Random.Shared`, `Regex` instances, `HttpClient` from `IHttpClientFactory`, `JsonSerializerOptions` that are fully configured before first use, `ILogger`, `IOptions<T>.Value`.** All are safe to share across threads.
- **YesSql `ISession` used from one request flow with `await` between calls.** Awaiting does not make it concurrent; only overlapping operations (parallel tasks, unawaited calls) do.
- **A `SemaphoreSlim` field in a singleton that is never disposed.** A semaphore without `AvailableWaitHandle` use holds no unmanaged resource; leaving it to the garbage collector is fine for a tenant singleton.
- **A `static readonly` `ConcurrentDictionary` or `ImmutableDictionary` used as a type-level cache of reflection data** (property accessors, compiled expressions keyed by `Type`). The key space is bounded by the types in the application and the values are immutable; this is a common and correct pattern.
- **`Task.WhenAny` with a delay to implement a timeout**, as long as the losing task is either cancelled through a token or harmless if it completes later. It is not "an unawaited task" in the sense of item 3.
- **`IAsyncDisposable` services disposed by the container**, and `await using` on a locker inside an `if (locked)` branch. The container awaits disposal at the end of the scope; nothing is leaked.
- **Optimistic retries** that reload the record, reapply the change and save again after a concurrency exception, with a bounded retry count. This is the intended way to resolve a lost-update conflict, not a retry storm.
- **Cache keys without the tenant name.** In OrchardCore, `IMemoryCache` and `ISignal` registered by the tenant container are per tenant, and a missing tenant prefix in a shared cache is a tenancy finding, not a concurrency one.

## Severity

Rate by consequence and by how easily real traffic triggers the interleaving.

**Critical**

- A race or async defect that corrupts or loses persistent data under normal concurrent use: lost updates on shared documents that drive security or configuration, duplicate irreversible side effects (payments, emails to many users, deletions) caused by missing atomicity or idempotency in a farm or on overlapping runs.
- Process-wide outage under ordinary load: blocking on async on a hot request path that starves the thread pool, a lock that is never released after an exception on a common path (all later requests hang), `async void` whose exceptions can crash the process.
- Corruption of a shared non thread-safe collection in a tenant singleton or static on a hot path (`Dictionary` writes from concurrent requests), which can produce infinite loops, wrong data for other users, or crashes.

**High**

- Fire-and-forget work that uses a disposed request scope, or runs before the transaction commits, causing intermittent failures or inconsistent data.
- Distributed lock misuse that defeats the exclusion: `locked` ignored, expiration far shorter than the work, a process-local lock protecting data shared across servers in a feature meant for farms.
- Cache invalidation that is sent before commit or tokens taken after the read, leaving stale data cached indefinitely for everyone.
- Parallel operations on one `ISession` or `DbContext`.
- Faulted tasks cached permanently, so one transient error disables a feature until restart.
- Background tasks keeping per-run state in fields.

**Medium**

- Check-then-act races with limited, recoverable effects (an occasional duplicate key exception, a duplicated non-critical log or notification).
- `ConcurrentDictionary` factories with side effects that make a counter or metric inaccurate, or run an expensive build twice.
- Cache stampede on a hot key whose duplicate factories have limited side effects (pure load spikes with correct results are rated under performance).
- Cancellation ignored in background tasks or long loops, delaying shutdown and holding locks or connections; `OperationCanceledException` logged as an error.
- Blocking on async on a moderately used path where starvation is possible only under heavy load.
- Mutation of cached objects with limited blast radius (cosmetic data).

**Low**

- Missing `CancellationToken` parameters on public async APIs that do short I/O.
- Undisposed linked `CancellationTokenSource` on a rare path.
- Benign races on diagnostics (a request counter that can drift), unbounded but slow-growing in-memory dictionaries keyed by trusted values.
- Over-broad locks that serialize work unnecessarily without correctness impact.
- Lock on `this` or a public object where no outside code currently takes it.

Raise one level when the defect is reachable by anonymous users, affects every tenant of the process, or concerns financial, security or configuration data. Lower one level when the path is admin-only and rare, when the effect is self-healing on the next request, or when the interleaving needs a farm and the feature is documented as single-server. If no realistic interleaving can be written down, do not report it.

# Reference: Multi-tenancy and OrchardCore conventions

## Scope

This reference covers how code behaves when one OrchardCore process serves many tenants, and whether a module follows the conventions that the modular runtime relies on. In OrchardCore every tenant runs in its own shell: a `ShellContext` with its own `ShellSettings`, its own dependency injection container built from the features enabled for that tenant, its own request pipeline and its own database connection or table prefix. The host process owns a small set of shared services (`IShellHost`, `IHttpContextAccessor`, the host `IConfiguration`, logging, the shell settings store) and builds, activates, reloads and releases shells on demand.

What belongs to this area:

- Isolation between tenants: any path by which data, configuration, cached values, files, cookies, tokens or background work of one tenant can be read, written or influenced by another tenant.
- Per-tenant dependency injection: which container a service is resolved from (host or shell), how `ShellScope` and `ShellSettings` are obtained, and whether service lifetimes are consistent with the shell model (singleton per shell, scoped per request or per shell scope).
- Static and process-wide state: static fields, static caches and other process-level storage that silently ignore tenant boundaries.
- Cache and storage keys: keys, file paths, table names, lock names and message channels that need the tenant identity and do not have it, or that add it where the runtime already isolates them.
- Shell lifetime: correct use of `IShellHost`, `ShellContext`, `ShellScope`, reload and release, and the danger of keeping references to a shell or its container after it has been replaced.
- Features and modules: `Manifest.cs`, feature identifiers and dependencies, `[Feature]` and `[RequireFeatures]` on startup classes and services, `DefaultTenantOnly`, `IsAlwaysEnabled`, `EnabledByDependencyOnly`.
- Startup, migration and initialization conventions: `StartupBase`, `ConfigureServices`, `Configure`, `Order`, data migrations (`DataMigration`, `CreateAsync`, `UpdateFromNAsync`), index registration, tenant events (`IModularTenantEvents`, `IFeatureEventHandler`), background tasks and deferred tasks.

What belongs elsewhere, so that the same defect is not reported twice:

- Missing permission checks, anti-forgery, encoding, injection and secrets handling belong to the security reference. A cross-tenant data leak caused by a wrong container or a shared static cache stays here, even though its impact is a confidentiality issue. A tenant admin who can call an action without the right permission is security.
- Races, locks, `async void`, `.Result` and thread-safety of shared collections belong to the concurrency reference. A static dictionary is reported here when the problem is that it is shared across tenants; it is reported under concurrency when the problem is that it is not thread-safe. If both apply, report it once here and mention the thread-safety aspect in the description.
- Cache hit ratio, N+1 database access, allocation and rendering cost belong to the performance reference. A cache key without the tenant belongs here; a cache that is never invalidated or too large belongs to performance unless the staleness is caused by a shell reload.
- Naming, duplication, dead code and general style belong to the quality reference. A startup class or migration that breaks an OrchardCore convention with a functional effect (wrong feature, broken migration chain, service never registered) stays here; a convention break with no runtime effect is at most low severity here or a quality note.

## How to analyse

Work from the outside of the module inwards: first learn which features exist and what they register, then follow each registered service to see what state it keeps and which container it lives in, then look at every place where code crosses a tenant or shell boundary.

1. **Read `Manifest.cs` first.** List the module and every `[assembly: Feature(...)]` with its `Id`, `Dependencies`, and flags such as `DefaultTenantOnly`, `IsAlwaysEnabled` and `EnabledByDependencyOnly`. Note which other modules the code clearly uses (interfaces, part types, services) and compare with the declared dependencies. A module may have only the implicit main feature (the module attribute itself) or several features; you need this map to judge every `[Feature]` attribute later.

2. **Read every startup class.** For each class deriving from `StartupBase`, record which feature it belongs to (no attribute means the main feature, `[Feature("Id")]` names another one), any `[RequireFeatures(...)]`, its `Order`, and every registration in `ConfigureServices` with its lifetime. Check `Configure` for middleware and endpoints. Confirm that each feature identifier used in attributes is spelled exactly as in the manifest; a mismatch means the class is attached to every feature of its module, so the registrations run whenever any of them is enabled, not only with the intended feature.

3. **Classify each registered service.** For every singleton, ask: what fields does it hold? Are any of them scoped services (`ISession`, `IContentManager`, `YesSql` stores used per request, `IHttpContextAccessor.HttpContext` captured as a value), per-request data, or references to a `ShellContext` or `IServiceProvider` that will outlive a reload? For every scoped and transient service, ask whether it is ever resolved from a root provider or captured by something longer lived.

4. **Search for static state.** Grep for `static` fields and properties that are not `const`, not `readonly` immutable values, and not caches keyed purely by `Type` or other process-wide facts. Every mutable static, static dictionary, static `Lazy<T>` holding tenant data, or static event is suspect: assemblies are loaded once per process, so a static is shared by all tenants.

5. **Find every cache, key and path.** Look at uses of `IMemoryCache`, `IDistributedCache`, `ISignal`, `IDocumentManager<T>`, `IVolatileDocumentManager<T>`, dynamic cache tags, file system paths, cookie names, lock keys and message bus channels. For each, decide which container the cache or store instance comes from and whether the backing storage is shared across tenants. Only then decide whether the key needs the tenant name.

6. **Find every shell boundary crossing.** Grep for `IShellHost`, `ShellScope`, `GetScopeAsync`, `UsingAsync`, `UsingChildScopeAsync`, `CreateChildScopeAsync`, `ShellContext`, `GetAllSettings`, `ReleaseShellContextAsync`, `ReloadShellContextAsync`, `IShellReleaseManager`, `AddDeferredTask`, and `Task.Run`. For each crossing, check: which tenant is targeted, whether its state is checked (`IsRunning()`), whether the scope is disposed, and whether services are resolved from the target scope and not from the caller's container.

7. **Follow data that leaves the request.** Work queued for later (background tasks, deferred tasks, timers, fire-and-forget tasks, event handlers, hosted services) runs outside the request that created it. Check that it carries the tenant identity explicitly or runs inside a shell scope created for it, and that it does not use the original request's scoped services after the request ended.

8. **Read migrations and index providers.** Check `Create`/`CreateAsync` and the `UpdateFromN` chain, that the class is registered with `AddDataMigration`, that it is attached to the same feature as the index providers and handlers that use its tables, that raw SQL uses the tenant's table prefix and dialect, and that nothing in a migration depends on an HTTP request or on a specific tenant.

9. **Check configuration sources.** Distinguish host `IConfiguration` from tenant `IShellConfiguration`, and tenant options configured in a module startup from options configured at the host. Look for tenant-specific values read from the host configuration or written into a process-wide object.

10. **Check URL, cookie and file conventions.** Tenants can be distinguished by host name or by URL prefix. Look for hard-coded `/` roots, cookie paths and names without tenant information, and files written under a shared folder without the tenant's directory.

11. **Confirm before reporting.** For every candidate finding, state the concrete scenario: two tenants A and B, which action on A, what B observes or what breaks after a reload. If you cannot describe the scenario using the actual container and lifetime rules below, it is probably not a tenancy bug. Use the "Not a problem" section to discard look-alikes.

Key facts to keep in mind during the whole analysis:

- A singleton registered in a module startup is a singleton per shell, not per process. Two tenants get two instances. When the shell is reloaded (a feature enabled or disabled, tenant settings changed), a new container is built and the old singletons are disposed once the last scope on the old shell ends.
- A singleton registered directly on the host service collection (outside `AddOrchardCms().ConfigureServices(...)`, or on the host `IServiceCollection` in `Program.cs`) is one instance for the process, and tenant containers see that same instance.
- `ShellSettings` is registered in each tenant container and describes that tenant. Injecting it is the normal way to know the current tenant.
- `ShellScope.Current` is ambient (async local). It is set for a request after tenant resolution and for scopes created through `ShellScope` or `IShellHost`. It is `null` in host-level code and in work that does not run under a shell scope.
- `IMemoryCache` and the default in-memory `IDistributedCache` are registered per tenant. The Redis-backed distributed cache uses an instance name that includes the tenant name.
- A tenant's YesSql store uses that tenant's connection string and table prefix, which may point at a database shared with other tenants.

## Checklist

1. **Singleton in a module captures a scoped service.** A singleton constructor takes `ISession`, `IContentManager`, `IAuthorizationService` with user context, or another scoped type.
   The captured instance belongs to the first request's scope, is disposed with it, and its state leaks between requests of that tenant.

2. **Singleton stores the current `HttpContext`, user or request data in a field.** Values such as user name, culture or request host are copied into a field once.
   The field is per shell, so all later requests of that tenant see the first request's values; under load this is a privacy defect inside the tenant.

3. **Mutable static field holds tenant data.** `static Dictionary`, `static List`, static settings object, static `Lazy<T>` filled from the database or site settings.
   Statics are per process; the first tenant to fill them wins and every other tenant reads its data.

4. **Static cache keyed by a tenant-defined name.** Keyed by content type name, part name, setting name, role name or URL, without the tenant.
   Tenants can define the same names with different meaning, so one tenant's definition is served to another.

5. **Host-level singleton keeps per-tenant state.** A service registered on the host collection holds a dictionary of results computed from one tenant's data.
   Host singletons are shared by every shell; unless keyed by tenant and cleared on release, data crosses tenants and outlives tenant removal.

6. **Cache key without tenant on a store shared across tenants.** A custom Redis connection, a static `MemoryCache`, a file cache in a shared folder, or a host-level cache instance.
   Only stores obtained from the tenant container are isolated; shared stores need the tenant name (or `TenantId`) in the key.

7. **Tenant name added where the runtime already isolates.** Not a defect by itself, but check consistency: mixing prefixed and unprefixed keys for the same entry causes misses and stale invalidation.
   Report only if the mismatch produces wrong behaviour.

8. **`IShellHost.GetScopeAsync` result not disposed.** A scope is obtained and used without `using`/`await using` or `UsingAsync`.
   Each live scope holds a reference on the shell; the old shell is never released after reload and its container leaks.

9. **Scope created for a tenant that is not running.** Code iterates all tenant settings and opens scopes without checking `IsRunning()`.
   Uninitialized or disabled tenants have no database or are meant to be off; creating their shell fails or wakes a disabled tenant.

10. **Services for another tenant resolved from the current container.** Code wants to act on tenant B but calls `_serviceProvider.GetService<T>()` or uses injected services of tenant A.
    The work runs against tenant A's database and settings while claiming to be for B.

11. **`ShellContext`, its `ServiceProvider` or a shell singleton kept beyond the shell's life.** Stored in a host-level field, a static, or a long-running task.
    After reload the reference points at a disposed container: `ObjectDisposedException`, stale settings, or writes to a released shell.

12. **Background work uses the request's scoped services.** `Task.Run`, a timer, or an unawaited task uses `ISession` or `IContentManager` captured from the request.
    The request scope is disposed when the response ends; the work fails or commits in an unexpected session. When the tenant stays correct and the only defect is the disposed scope, report it once under concurrency; report it here when the work loses or changes the tenant.

13. **Background work relies on `ShellScope.Current` after the request.** Code reads `ShellScope.Current` or `HttpContext` inside a callback that runs later.
    The ambient scope may be gone or disposed; carry `ShellSettings` (or the tenant name) and open a new scope through `IShellHost`.

14. **Deferred work implemented by hand instead of `ShellScope.AddDeferredTask`.** Work meant to run after the current unit of work is queued on the thread pool.
    `AddDeferredTask` runs in a fresh scope of the same shell after the current one completes, which keeps tenant and lifetime correct.

15. **`IHostedService` registered in a module startup.** A module adds `services.AddHostedService<T>()` expecting it to run per tenant.
    Tenant containers are not started by the generic host; use `IBackgroundTask` or tenant events, or register a host service that iterates shells explicitly.

16. **Host-level service iterates tenants without a scope per tenant.** A host service loops over shell settings and resolves tenant services from the host provider.
    Host providers do not contain tenant services; each tenant needs its own `ShellScope`, created, used and disposed in the loop.

17. **Tenant configuration read from host `IConfiguration`.** Tenant-specific values come from `IConfiguration["OrchardCore:..."]` instead of `IShellConfiguration` or tenant options.
    All tenants get the same value, and per-tenant overrides in configuration are ignored.

18. **Options mutated at runtime from tenant data.** `IOptions<T>.Value` changed in place, or a host-level options object updated by one tenant.
    Per-shell options are cached per container; host options are shared, so the last writer wins for every tenant.

19. **Raw SQL with hard-coded table names.** Statements use `"ContentItemIndex"` or `"Document"` without the configured table prefix and schema.
    Tenants sharing a database are separated only by prefix; the statement reads or modifies another tenant's tables, or fails.

20. **Database connection created outside the tenant store.** A new connection built from a global connection string instead of the tenant's `IStore` or `IDbConnectionAccessor`.
    The tenant may have its own connection string and provider; global connections target the wrong database.

21. **Files written under a shared path.** Paths built from `ContentRootPath` or a fixed `App_Data` subfolder without the tenant directory.
    Two tenants overwrite each other's files; use `ShellOptions` and the tenant name to build a tenant folder.

22. **Cookie, header or storage name without tenant isolation.** Custom cookies with a fixed name and `Path = "/"`.
    Tenants on the same host with URL prefixes share cookies, so one tenant can read or overwrite another's value.

23. **URLs built with a hard-coded root.** `"/admin/..."` or `"/" + slug` instead of `Url.Content("~/...")`, `PathBase` or route generation.
    Prefixed tenants get links pointing at the Default tenant or at a different tenant.

24. **Hard-coded `"Default"` tenant where the current tenant is meant.** Code compares or loads `ShellSettings.DefaultShellName` to get "the" settings.
    Behaviour is correct only on the Default tenant and silently wrong on all others.

25. **Data protection or signing keys from a shared provider.** A host-level `IDataProtectionProvider`, a static key, or a single certificate used for tokens.
    A token issued by one tenant validates on another; tenant containers provide isolated data protection.

26. **Lock key or message channel without tenant on a shared backend.** A distributed lock or pub/sub channel named only after the task.
    The OrchardCore lock service is tenant-aware, but custom Redis or database locks are not; tenants block each other or receive each other's messages.

27. **Missing manifest dependency for a service used from another module.** A startup injects or registers against a type from another feature without declaring it.
    When that feature is disabled, resolution fails at runtime; also registration order is not guaranteed, so overrides may be overwritten.

28. **Service replacement without a dependency on the feature that registered the original.** Code calls `services.Replace(...)` or registers a second implementation expecting to win.
    Startups run in dependency order; without the dependency, the other feature may register later and silently win.

29. **`[Feature]` identifier does not match the manifest.** Typo, renamed feature, or a feature id from another module.
    An id that matches no feature of the module makes OrchardCore attach the class to all features of the module, so its services are registered as soon as any of them (usually the main feature) is enabled, even when the intended feature is off.

30. **Optional integration registered without `[RequireFeatures]`.** A startup that wires into another feature (deployment steps, workflow activities, admin menu) is unconditional.
    If the other feature is disabled, its types are missing; guard the startup with `[RequireFeatures("...")]` instead of making it a hard dependency.

31. **Hard dependency used where an optional integration was intended.** A feature names another feature in `Dependencies` only to add a small integration.
    Enabling the module forces unrelated features on every tenant; reported as low or medium depending on side effects.

32. **Wrong use of `DefaultTenantOnly`, `IsAlwaysEnabled` or `EnabledByDependencyOnly`.** A feature that manages all tenants is not restricted to the Default tenant, or a tenant-local feature is restricted.
    Tenant management capabilities exposed on ordinary tenants let one tenant act on others.

33. **Data migration not registered or attached to the wrong feature.** `Migrations` class exists but `AddDataMigration<T>()` is missing, or it sits in a startup of another feature.
    Index tables are never created, or created only when an unrelated feature is enabled.

34. **Migration chain broken.** A method returns a number that no `UpdateFromN` continues from, numbers reused, or an existing step edited instead of a new step added.
    Each tenant stores its migration version; changing published steps leaves existing tenants and new tenants with different schemas.

35. **Migration depends on request or tenant specifics.** A migration reads `HttpContext`, the current user, `ShellScope` of another tenant, or hard-coded tenant names.
    Migrations run during setup and feature enabling, possibly triggered from another tenant's request, and must work for any tenant.

36. **Index provider and its table in different features.** `AddIndexProvider<T>()` is in one feature and the migration creating the table in another.
    Enabling one without the other makes YesSql write to a missing table.

37. **Initialization in a constructor instead of tenant events.** A shell singleton performs database work or loads settings in its constructor.
    Construction can happen during container build or setup, before the tenant database exists; use `IModularTenantEvents.ActivatingAsync` or lazy loading in a scope.

38. **Feature event handler acts on every feature.** An `IFeatureEventHandler` implementation or `FeatureEventHandler` override reacts without checking `feature.Id`.
    It runs its setup or cleanup when any feature is installed or disabled.

39. **Settings change does not trigger a shell release when one is required.** Code changes values that are read once per shell (options, registrations) but does not call `IShellReleaseManager.RequestRelease()`.
    The tenant keeps the old values until restart, or until some unrelated reload.

40. **Shell released or reloaded too eagerly.** A frequently called code path calls `ReleaseShellContextAsync` or `ReloadShellContextAsync`.
    Every call rebuilds the container and drops caches for all requests of that tenant; on a cluster it may propagate to every node.

41. **Tenant removal leaves data behind.** A module that creates external resources per tenant (indexes, folders, queues, external tables) has no `IShellRemovingHandler` or equivalent cleanup.
    Removed tenants leave orphaned data that a new tenant with the same name may inherit.

42. **Middleware or endpoint registered at host level that touches tenant services.** Custom middleware added in `Program.cs` before `UseOrchardCore()` resolves tenant types.
    The host pipeline runs before tenant resolution; tenant services are not available or come from the wrong scope.

43. **Event or signal shared through a static.** Static C# events, static `CancellationTokenSource` or static observers used to notify changes.
    Every tenant receives every other tenant's notifications and handlers keep disposed shells alive.

44. **Background task keeps per-run state in fields across tenants by static or host registration.** An `IBackgroundTask` registered at host level or using static fields for "last run" state.
    Module-level background tasks are per shell; statics or host registrations mix schedules and state across tenants.

45. **Tenant identity taken from user input.** Code accepts a tenant name from a query string, form or header and opens that tenant's scope.
    Unless this is an explicitly authorized tenant management feature on the Default tenant, one tenant's user can act inside another tenant.

## Patterns in OrchardCore and .NET

### 1. Singleton capturing a scoped YesSql session

Bad:

```csharp
// Registered with services.AddSingleton<IBlogStatistics, BlogStatistics>();
public sealed class BlogStatistics : IBlogStatistics
{
    private readonly YesSql.ISession _session;

    public BlogStatistics(YesSql.ISession session)
    {
        _session = session; // first request's session, disposed when it ends
    }

    public Task<int> CountPostsAsync()
        => _session.QueryIndex<BlogPostIndex>().CountAsync();
}
```

Good:

```csharp
// Registered as scoped: one instance per request or per shell scope.
public sealed class BlogStatistics : IBlogStatistics
{
    private readonly YesSql.ISession _session;

    public BlogStatistics(YesSql.ISession session) => _session = session;

    public Task<int> CountPostsAsync()
        => _session.QueryIndex<BlogPostIndex>().CountAsync();
}

// services.AddScoped<IBlogStatistics, BlogStatistics>();
```

If the service must stay a singleton (for example to hold a cache), resolve the session inside a scope at call time, such as through `ShellScope.Services` while a scope is active, or by creating a child scope.

### 2. Static cache shared by all tenants

Bad:

```csharp
public sealed class FormDefinitionProvider
{
    // Shared by every tenant in the process.
    private static readonly ConcurrentDictionary<string, FormDefinition> s_cache = new();

    private readonly IContentDefinitionManager _definitions;

    public FormDefinitionProvider(IContentDefinitionManager definitions) => _definitions = definitions;

    public async Task<FormDefinition> GetAsync(string contentType)
    {
        if (s_cache.TryGetValue(contentType, out var cached))
        {
            return cached;
        }

        var type = await _definitions.GetTypeDefinitionAsync(contentType);
        var result = FormDefinition.From(type);
        s_cache[contentType] = result;
        return result;
    }
}
```

Good:

```csharp
// Registered as a singleton in the module startup: one instance per tenant shell.
public sealed class FormDefinitionProvider
{
    private readonly ConcurrentDictionary<string, FormDefinition> _cache = new();
    private readonly IServiceProvider _services;

    public FormDefinitionProvider(IServiceProvider services) => _services = services;

    public async Task<FormDefinition> GetAsync(string contentType)
    {
        if (_cache.TryGetValue(contentType, out var cached))
        {
            return cached;
        }

        var definitions = ShellScope.Services.GetRequiredService<IContentDefinitionManager>();
        var type = await definitions.GetTypeDefinitionAsync(contentType);
        return _cache.GetOrAdd(contentType, FormDefinition.From(type));
    }
}
```

An instance field in a shell singleton is isolated per tenant and dropped on reload. Invalidation when definitions change is still needed (for example with `ISignal`), but that is a correctness concern of the cache itself, not of tenancy.

### 3. Cache key without tenant on a shared external store

Bad:

```csharp
public sealed class NewsletterCounter
{
    private readonly IConnectionMultiplexer _redis; // registered once at host level

    public NewsletterCounter(IConnectionMultiplexer redis) => _redis = redis;

    public Task<long> IncrementAsync(string listName)
        => _redis.GetDatabase().StringIncrementAsync($"newsletter:{listName}");
}
```

Good:

```csharp
public sealed class NewsletterCounter
{
    private readonly IConnectionMultiplexer _redis;
    private readonly ShellSettings _shellSettings;

    public NewsletterCounter(IConnectionMultiplexer redis, ShellSettings shellSettings)
    {
        _redis = redis;
        _shellSettings = shellSettings;
    }

    public Task<long> IncrementAsync(string listName)
        => _redis.GetDatabase().StringIncrementAsync(
            $"{_shellSettings.TenantId}:newsletter:{listName}");
}
```

The tenant identifier is needed because the backend is shared. `TenantId` survives a rename of the tenant, while `Name` is human readable; either is better than nothing, but be consistent. By contrast, keys used with the `IMemoryCache` or `IDistributedCache` resolved from the tenant container do not need the prefix.

### 4. Scope obtained from IShellHost and never disposed

Bad:

```csharp
public async Task<int> CountUsersAsync(string tenantName)
{
    var scope = await _shellHost.GetScopeAsync(tenantName);
    var session = scope.ServiceProvider.GetRequiredService<YesSql.ISession>();

    return await session.QueryIndex<UserIndex>().CountAsync();
    // scope never disposed: the shell keeps an active scope forever
}
```

Good:

```csharp
public async Task<int> CountUsersAsync(string tenantName)
{
    if (!_shellHost.TryGetSettings(tenantName, out var settings) || !settings.IsRunning())
    {
        return 0;
    }

    var count = 0;
    var scope = await _shellHost.GetScopeAsync(settings);

    await scope.UsingAsync(async s =>
    {
        var session = s.ServiceProvider.GetRequiredService<YesSql.ISession>();
        count = await session.QueryIndex<UserIndex>().CountAsync();
    });

    return count;
}
```

`UsingAsync` activates the shell if needed, sets the ambient scope, runs the delegate and disposes the scope, which also runs deferred tasks and lets a released shell be disposed.

### 5. Iterating tenants from host code

Bad:

```csharp
// Host-level hosted service.
public sealed class NightlyReport : BackgroundService
{
    private readonly IShellHost _shellHost;
    private readonly IServiceProvider _hostServices;

    public NightlyReport(IShellHost shellHost, IServiceProvider hostServices)
    {
        _shellHost = shellHost;
        _hostServices = hostServices;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        foreach (var settings in _shellHost.GetAllSettings())
        {
            // Host provider has no tenant services; and no tenant is selected.
            var reporter = _hostServices.GetRequiredService<IReportBuilder>();
            await reporter.BuildAsync(stoppingToken);
        }
    }
}
```

Good:

```csharp
protected override async Task ExecuteAsync(CancellationToken stoppingToken)
{
    foreach (var settings in _shellHost.GetAllSettings().Where(s => s.IsRunning()))
    {
        if (stoppingToken.IsCancellationRequested)
        {
            break;
        }

        var scope = await _shellHost.GetScopeAsync(settings);

        await scope.UsingAsync(async s =>
        {
            var reporter = s.ServiceProvider.GetService<IReportBuilder>();

            // Null when the feature providing it is not enabled for this tenant.
            if (reporter is not null)
            {
                await reporter.BuildAsync(stoppingToken);
            }
        });
    }
}
```

Note that a feature-provided service may be absent in some tenants; `GetService` plus a null check is correct, `GetRequiredService` would make one tenant's configuration break the loop for all. For work that should run per tenant on a schedule, an `IBackgroundTask` registered in the module is usually the better design, because the background service already creates a scope per tenant.

### 6. Fire-and-forget work using the request scope

Bad:

```csharp
[HttpPost]
public async Task<IActionResult> Publish(string contentItemId)
{
    var item = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    await _contentManager.PublishAsync(item);

    // Runs after the request scope (and _session) is disposed.
    _ = Task.Run(async () =>
    {
        var subscribers = await _session.Query<Subscriber, SubscriberIndex>().ListAsync();
        await _notifier.NotifyAsync(subscribers, item);
    });

    return RedirectToAction(nameof(Index));
}
```

Good:

```csharp
[HttpPost]
public async Task<IActionResult> Publish(string contentItemId)
{
    var item = await _contentManager.GetAsync(contentItemId, VersionOptions.Latest);
    await _contentManager.PublishAsync(item);

    var publishedId = item.ContentItemId;

    // Runs after this scope completes, in a new scope of the same tenant shell.
    ShellScope.AddDeferredTask(async scope =>
    {
        var session = scope.ServiceProvider.GetRequiredService<YesSql.ISession>();
        var notifier = scope.ServiceProvider.GetRequiredService<ISubscriberNotifier>();

        var subscribers = await session.Query<Subscriber, SubscriberIndex>().ListAsync();
        await notifier.NotifyAsync(subscribers, publishedId);
    });

    return RedirectToAction(nameof(Index));
}
```

Only simple values (identifiers) cross into the deferred task; everything else is resolved from the new scope.

### 7. Keeping a ShellContext or tenant container in a host singleton

Bad:

```csharp
// Host-level singleton.
public sealed class TenantServiceCache
{
    private readonly ConcurrentDictionary<string, IServiceProvider> _providers = new();
    private readonly IShellHost _shellHost;

    public TenantServiceCache(IShellHost shellHost) => _shellHost = shellHost;

    public async Task<IServiceProvider> GetAsync(ShellSettings settings)
    {
        if (!_providers.TryGetValue(settings.Name, out var provider))
        {
            var context = await _shellHost.GetOrCreateShellContextAsync(settings);
            provider = context.ServiceProvider;
            _providers[settings.Name] = provider; // stale after the next reload
        }

        return provider;
    }
}
```

Good:

```csharp
public sealed class TenantWorkRunner
{
    private readonly IShellHost _shellHost;

    public TenantWorkRunner(IShellHost shellHost) => _shellHost = shellHost;

    public async Task RunAsync(string tenant, Func<IServiceProvider, Task> work)
    {
        // Always ask the host for the current shell; never store its container.
        var (scope, success) = await _shellHost.TryGetScopeAsync(tenant);
        if (!success)
        {
            return;
        }

        await scope.UsingAsync(s => work(s.ServiceProvider));
    }
}
```

Shells are replaced on feature changes and settings updates. The host owns the current instance; callers must ask for it each time.

### 8. Tenant configuration from host IConfiguration

Bad:

```csharp
public sealed class Startup : StartupBase
{
    private readonly IConfiguration _configuration; // host configuration

    public Startup(IConfiguration configuration) => _configuration = configuration;

    public override void ConfigureServices(IServiceCollection services)
    {
        services.Configure<NewsletterOptions>(
            _configuration.GetSection("OrchardCore:Newsletter"));
    }
}
```

Good:

```csharp
public sealed class Startup : StartupBase
{
    private readonly IShellConfiguration _shellConfiguration; // tenant configuration

    public Startup(IShellConfiguration shellConfiguration) => _shellConfiguration = shellConfiguration;

    public override void ConfigureServices(IServiceCollection services)
    {
        services.Configure<NewsletterOptions>(
            _shellConfiguration.GetSection("Newsletter"));
    }
}
```

`IShellConfiguration` merges the global `OrchardCore` section with the tenant's own section, so a global default still applies while each tenant can override it. Reading the host configuration is correct only for options that are deliberately process-wide.

### 9. Raw SQL without the tenant table prefix

Bad:

```csharp
public async Task<int> PurgeOldEntriesAsync(DateTime before)
{
    await using var connection = _store.Configuration.ConnectionFactory.CreateConnection();
    await connection.OpenAsync();

    return await connection.ExecuteAsync(
        "DELETE FROM AuditEntryIndex WHERE CreatedUtc < @before", new { before });
}
```

Good:

```csharp
public async Task<int> PurgeOldEntriesAsync(DateTime before)
{
    var configuration = _store.Configuration;
    var dialect = configuration.SqlDialect;
    var table = dialect.QuoteForTableName(
        configuration.TablePrefix + nameof(AuditEntryIndex), configuration.Schema);
    var column = dialect.QuoteForColumnName(nameof(AuditEntryIndex.CreatedUtc));

    await using var connection = configuration.ConnectionFactory.CreateConnection();
    await connection.OpenAsync();

    return await connection.ExecuteAsync(
        $"DELETE FROM {table} WHERE {column} < @before", new { before });
}
```

The tenant's `IStore` already carries the right connection factory, prefix, schema and dialect. Hard-coded table names work in development (one tenant, no prefix) and break, or touch another tenant's rows, in shared-database deployments.

### 10. Shared file location

Bad:

```csharp
public sealed class ExportStore
{
    private readonly IWebHostEnvironment _environment;

    public ExportStore(IWebHostEnvironment environment) => _environment = environment;

    public string GetExportPath(string fileName)
        => Path.Combine(_environment.ContentRootPath, "App_Data", "Exports", fileName);
}
```

Good:

```csharp
public sealed class ExportStore
{
    private readonly string _root;

    public ExportStore(IOptions<ShellOptions> shellOptions, ShellSettings shellSettings)
    {
        var options = shellOptions.Value;
        _root = Path.Combine(
            options.ShellsApplicationDataPath,
            options.ShellsContainerName,
            shellSettings.Name,
            "Exports");
    }

    public string GetExportPath(string fileName)
        => Path.Combine(_root, Path.GetFileName(fileName));
}
```

The tenant folder is where OrchardCore keeps each tenant's files. Path validation of `fileName` is a security topic; the tenant segment is the tenancy topic.

### 11. Optional integration with another feature

Bad:

```csharp
// Unconditional startup in the Blog module: references deployment types.
public sealed class DeploymentStartup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        services.AddDeployment<BlogSettingsDeploymentSource,
            BlogSettingsDeploymentStep, BlogSettingsDeploymentStepDriver>();
    }
}
```

Good:

```csharp
// Registered only when the deployment feature is also enabled for the tenant.
[RequireFeatures("OrchardCore.Deployment")]
public sealed class DeploymentStartup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        services.AddDeployment<BlogSettingsDeploymentSource,
            BlogSettingsDeploymentStep, BlogSettingsDeploymentStepDriver>();
    }
}
```

`[RequireFeatures]` keeps the integration optional. Enabling or disabling the other feature reloads the shell, so the conditional registration is re-evaluated automatically. A hard `Dependencies` entry in the manifest is right when the module cannot work without the other feature.

### 12. Feature attribute that does not match the manifest

Bad:

```csharp
// Manifest.cs
[assembly: Feature(
    Id = "Contoso.Reviews.Moderation",
    Name = "Review Moderation",
    Dependencies = ["Contoso.Reviews", "OrchardCore.Workflows"],
    Category = "Content")]

// Startup.cs
[Feature("Contoso.Review.Moderation")] // typo: singular "Review"
public sealed class ModerationStartup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        services.AddActivity<ModerateReviewTask, ModerateReviewTaskDisplayDriver>();
    }
}
```

Good:

```csharp
// A shared constants class prevents silent mismatches.
public static class ReviewsFeatureIds
{
    public const string Area = "Contoso.Reviews";
    public const string Moderation = Area + ".Moderation";
}

[assembly: Feature(
    Id = ReviewsFeatureIds.Moderation,
    Name = "Review Moderation",
    Dependencies = [ReviewsFeatureIds.Area, "OrchardCore.Workflows"],
    Category = "Content")]

[Feature(ReviewsFeatureIds.Moderation)]
public sealed class ModerationStartup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        services.AddActivity<ModerateReviewTask, ModerateReviewTaskDisplayDriver>();
    }
}
```

Also check that a feature which registers workflow activities depends on the workflows feature, as here; otherwise the activity types reference services that are not present.

### 13. Migration chain and registration

Bad:

```csharp
public sealed class Migrations : DataMigration
{
    public async Task<int> CreateAsync()
    {
        await SchemaBuilder.CreateMapIndexTableAsync<ReviewIndex>(table => table
            .Column<string>(nameof(ReviewIndex.ContentItemId), c => c.WithLength(26))
            .Column<int>(nameof(ReviewIndex.Rating))
            // Column added later by editing the published step:
            .Column<bool>(nameof(ReviewIndex.Approved)));

        return 1;
    }
}

// Startup: migration registered in the main feature, index provider in another.
```

Good:

```csharp
public sealed class Migrations : DataMigration
{
    public async Task<int> CreateAsync()
    {
        await SchemaBuilder.CreateMapIndexTableAsync<ReviewIndex>(table => table
            .Column<string>(nameof(ReviewIndex.ContentItemId), c => c.WithLength(26))
            .Column<int>(nameof(ReviewIndex.Rating))
            .Column<bool>(nameof(ReviewIndex.Approved)));

        // New tenants run only CreateAsync, so it creates the final shape
        // and returns the latest version.
        return 2;
    }

    public async Task<int> UpdateFrom1Async()
    {
        // Existing tenants at version 1 receive the new column here.
        await SchemaBuilder.AlterIndexTableAsync<ReviewIndex>(table => table
            .AddColumn<bool>(nameof(ReviewIndex.Approved)));

        return 2;
    }
}

[Feature(ReviewsFeatureIds.Area)]
public sealed class Startup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        services.AddIndexProvider<ReviewIndexProvider>();
        services.AddDataMigration<Migrations>();
    }
}
```

Each tenant records the last version it reached. A published step must never change; new tenants and old tenants must end with the same schema. The index provider and the migration that creates its table belong to the same feature.

### 14. Initialization in a constructor

Bad:

```csharp
public sealed class SiteBannerService : ISiteBannerService
{
    private readonly BannerSettings _settings;

    public SiteBannerService(ISiteService siteService)
    {
        // Runs whenever the container builds the singleton, possibly during
        // setup before the tenant database exists; blocks on async code.
        _settings = siteService.GetSettingsAsync<BannerSettings>().GetAwaiter().GetResult();
    }
}
```

Good:

```csharp
public sealed class SiteBannerService : ISiteBannerService
{
    private readonly ISiteService _siteService;

    public SiteBannerService(ISiteService siteService) => _siteService = siteService;

    // Settings are read when needed; ISiteService caches per tenant and
    // refreshes when the site settings document changes.
    public Task<BannerSettings> GetSettingsAsync()
        => _siteService.GetSettingsAsync<BannerSettings>();
}
```

When work must happen once per shell activation (warming a cache, subscribing to something), implement `ModularTenantEvents` and override `ActivatingAsync` or `ActivatedAsync`, and release resources in `TerminatingAsync`.

### 15. Hosted service registered in a module

Bad:

```csharp
public sealed class Startup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        // Never started: the generic host does not start tenant containers' hosted services.
        services.AddHostedService<FeedRefreshService>();
    }
}
```

Good:

```csharp
[BackgroundTask(
    Title = "Feed refresh",
    Schedule = "*/15 * * * *",
    Description = "Refreshes remote feeds for this tenant.")]
public sealed class FeedRefreshTask : IBackgroundTask
{
    public async Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken)
    {
        // serviceProvider is a scope of the tenant this run belongs to.
        var refresher = serviceProvider.GetRequiredService<IFeedRefresher>();
        await refresher.RefreshAllAsync(cancellationToken);
    }
}

public sealed class Startup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        services.AddSingleton<IBackgroundTask, FeedRefreshTask>();
        services.AddScoped<IFeedRefresher, FeedRefresher>();
    }
}
```

The background tasks feature runs each registered task in every running tenant where it is registered, with a fresh scope per run, and honours per-tenant task settings.

### 16. Reacting to only the relevant feature

Bad:

```csharp
public sealed class ReviewsFeatureHandler : FeatureEventHandler
{
    private readonly IReviewIndexManager _indexManager;

    public ReviewsFeatureHandler(IReviewIndexManager indexManager) => _indexManager = indexManager;

    public override Task DisabledAsync(IFeatureInfo feature)
        => _indexManager.DeleteAllAsync(); // runs when ANY feature is disabled
}
```

Good:

```csharp
public sealed class ReviewsFeatureHandler : FeatureEventHandler
{
    private readonly IReviewIndexManager _indexManager;

    public ReviewsFeatureHandler(IReviewIndexManager indexManager) => _indexManager = indexManager;

    public override Task DisabledAsync(IFeatureInfo feature)
    {
        if (feature.Id != ReviewsFeatureIds.Area)
        {
            return Task.CompletedTask;
        }

        return _indexManager.DeleteAllAsync();
    }
}
```

Feature events are raised once per feature change in the tenant; handlers must filter by `feature.Id`. For irreversible cleanup prefer the tenant removal hook or uninstall events over disable, because disable is often temporary.

### 17. Hard-coded Default tenant

Bad:

```csharp
public async Task<string> GetPublicBaseUrlAsync()
{
    // Assumes the code always runs in the Default tenant.
    var settings = _shellHost.GetSettings(ShellSettings.DefaultShellName);
    return $"https://{settings.RequestUrlHost}/";
}
```

Good:

```csharp
public string GetPublicBaseUrl(HttpRequest request)
{
    // The current tenant's base, including any URL prefix (PathBase).
    return $"{request.Scheme}://{request.Host}{request.PathBase}/";
}
```

Where no request exists (background work), use the tenant's own `ShellSettings` (`RequestUrlHosts`, `RequestUrlPrefix`) or the site's configured base URL setting, never the Default tenant's values.

### 18. Tenant name taken from user input

Bad:

```csharp
[HttpGet]
public async Task<IActionResult> Stats(string tenant)
{
    var scope = await _shellHost.GetScopeAsync(tenant); // any tenant, any caller
    var result = 0;
    await scope.UsingAsync(async s =>
        result = await s.ServiceProvider.GetRequiredService<IStatsService>().CountAsync());
    return Ok(result);
}
```

Good:

```csharp
[HttpGet]
public async Task<IActionResult> Stats()
{
    // Act on the tenant serving this request; cross-tenant access belongs only
    // in a Default-tenant-only feature with its own permission checks.
    var result = await _statsService.CountAsync();
    return Ok(result);
}
```

When cross-tenant access is genuinely required (tenant management), verify that the code runs in the Default tenant (`_shellSettings.IsDefaultShell()`), that the feature is marked `DefaultTenantOnly`, and that authorization is enforced (the permission part belongs to the security reference).

## Not a problem

These look suspicious at first sight but are correct in OrchardCore. Do not report them unless a further, specific defect is present.

- **`services.AddSingleton<...>()` in a module startup.** This is a singleton per tenant shell. Two tenants get two instances, and the instance is replaced when the shell reloads. Holding tenant data in instance fields of such a singleton is isolated by tenant. Report it only if the singleton captures scoped services or per-request data.

- **Injecting `ShellSettings` into a singleton.** `ShellSettings` is registered per tenant container and identifies that tenant for the life of the shell. When the tenant settings change, the shell is rebuilt with a new instance.

- **`IMemoryCache` keys without the tenant name.** The memory cache is registered at tenant level, so each tenant has its own instance. Adding the tenant name is harmless but unnecessary.

- **`IDistributedCache` keys without the tenant name**, when the cache is resolved from the tenant container. The default implementation is an in-memory cache per tenant, and the Redis implementation configures an instance name that already includes the tenant. Only custom clients of a shared backend need explicit tenant keys.

- **`ISignal`, `IDocumentManager<T>`, `ISiteService` and dynamic cache tags without tenant keys.** These are tenant-level services; their keys live in a tenant's own namespace.

- **`IDistributedLock` keys without the tenant name.** The OrchardCore lock services are tenant-level, and the Redis lock prefixes keys with the tenant. Custom locks on a shared backend are different.

- **Injecting `IShellHost` into a tenant service.** `IShellHost` is a host singleton visible from every tenant. Using it is normal for tenant management, cross-tenant administration in the Default tenant, and for creating scopes of the current tenant (`GetScopeAsync(_shellSettings)`). The concern is how scopes are used, not the injection.

- **`IHttpContextAccessor` in a singleton.** The accessor is designed to be a singleton and returns the current request's context. Reading `HttpContext` at call time inside a request is correct; storing the returned context in a field is not.

- **`ShellScope.Current` or `ShellScope.Services` used inside a request, a background task run or a scope created by `UsingAsync`.** The ambient scope is set in all these situations.

- **`ShellScope.AddDeferredTask` and `ShellScope.RegisterBeforeDispose`.** These are the intended ways to run work after the current unit of work in the right tenant.

- **Static readonly immutable data.** Constants, static readonly arrays of fixed strings, compiled `Regex` instances, `JsonSerializerOptions` configured once, and static caches keyed only by CLR `Type` or member metadata (for example reflection results) are the same for every tenant.

- **Static helper and extension methods** that use only their parameters. Statelessness makes them tenant-neutral.

- **Startup without a `[Feature]` attribute.** It belongs to the module's main feature (the one whose identifier equals the module identifier). This is the normal pattern for single-feature modules and for the main startup of multi-feature modules.

- **Migration numbers that are not consecutive.** `CreateAsync` may return any number, and the chain may jump (for example `UpdateFrom3Async` returning 5), as long as every returned number is continued by the next method or is the final version.

- **`CreateAsync` creating the final schema while `UpdateFromN` methods also exist.** This is the recommended shape: new tenants take the short path, existing tenants walk the updates. Both must arrive at the same result.

- **`SchemaBuilder` calls without a table prefix.** `SchemaBuilder` and YesSql index tables apply the tenant prefix and schema automatically. Only raw SQL needs it explicitly.

- **`[RequireFeatures]` without a matching manifest dependency.** This is the intended way to make an integration optional. A manifest dependency is not required, and adding one would force the other feature on.

- **Checking `IsDefaultShell()` or `ShellSettings.DefaultShellName` in tenant management or setup code.** Some capabilities are by design limited to the Default tenant. Hard-coding the Default tenant is a defect only where the current tenant was meant.

- **Iterating `GetAllSettings()` in Default-tenant-only features**, as long as each tenant's state is checked and scopes are disposed.

- **A host-level singleton keyed by tenant name with cleanup.** A process-wide registry that stores entries per tenant and removes them on tenant release or removal (for example through tenant events) can be correct. Check the key and the cleanup, not the existence of the registry.

- **Options configured in a module startup with `services.Configure<T>(...)`.** Each tenant container has its own options pipeline; options configured here are per tenant.

- **Data protection, anti-forgery and authentication cookies set up by OrchardCore.** These are already isolated per tenant (key ring, cookie names and paths). Only custom cookies, custom tokens and custom key storage need review.

- **Per-tenant background task singletons with instance fields.** A background task registered in a module startup is instantiated per shell; its fields are not shared with other tenants.

- **Middleware added in a module's `Configure`.** It runs in that tenant's pipeline, after tenant resolution, with the tenant's request services.

## Severity

Judge severity by the blast radius across tenants first, then by how likely the triggering condition is, then by how easily the damage is noticed and repaired.

**Critical**

- Data of one tenant can be read or modified by another tenant through normal use: a static or host-level cache of content, users or settings keyed without tenant; raw SQL that ignores the table prefix in a shared database; files written to a shared folder and served back to other tenants.
- Security tokens, keys or cookies issued by one tenant are accepted by another, or a user of one tenant can act inside another tenant (tenant name from user input, shared data protection keys, shared signing material).
- A defect in one tenant makes every tenant fail: a host-level component that throws or stops when a single tenant is misconfigured, disabled or removed, or that crashes the process.

**High**

- Cross-request or cross-user leakage inside one tenant caused by lifetime errors: a shell singleton that captured a scoped session, user or request data.
- Shell lifetime leaks that grow with tenants or reloads: undisposed scopes from `IShellHost`, host references to `ShellContext` or tenant containers, static event handlers that keep released shells alive. These produce memory growth, stale data after reload, or `ObjectDisposedException` under ordinary operations such as enabling a feature.
- Background or deferred work that loses its tenant context or runs against the wrong tenant, causing lost writes or writes to another tenant's data without a direct read path.
- Feature wiring that makes a module fail on enable or at first request in a common configuration: missing manifest dependency for a required service, startup attached to a wrong or misspelled feature so services are registered with the wrong feature set, index provider without its table.
- Migration chain errors that leave existing tenants with a different schema than new tenants, or that fail on tenants already deployed.

**Medium**

- Tenant-specific configuration read from host configuration, so per-tenant overrides are ignored but no data crosses tenants.
- Hard-coded root URLs, cookie paths or Default tenant assumptions that break behaviour on prefixed or non-Default tenants without leaking data.
- Missing cleanup on tenant removal, leaving orphaned resources that are not reachable by other tenants unless a tenant is recreated with the same name.
- Settings changes that need a shell release and do not request it, leaving stale behaviour until restart.
- Excessive shell reloads or releases on frequent code paths, which degrade every request of the tenant.
- Feature event handlers that act on unrelated features with recoverable effects.
- Optional integrations made unconditional, so a disabled companion feature causes errors in parts of the module only.

**Low**

- Convention breaks with no observed runtime effect: unnecessary tenant prefixes on keys of tenant-level caches (when consistent), hard dependencies where an optional `[RequireFeatures]` integration would be cleaner, missing feature identifier constants, unusual but working startup `Order`.
- Initialization in constructors that is currently harmless but fragile during setup.
- Missing `IsRunning()` checks in Default-tenant-only administration code where failure is caught and reported.

When reporting, state the tenancy scenario explicitly (which tenants, which action, what is observed), name the container and lifetime that make the defect possible, and propose the OrchardCore mechanism that fixes it (tenant-level registration, `ShellScope`, `IShellHost` scope with `UsingAsync`, `IShellConfiguration`, tenant table prefix, tenant folder, `[RequireFeatures]`, migration step).
