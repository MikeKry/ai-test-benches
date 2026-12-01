---
name: oc-security-reviewer
description: Security specialist for analysing OrchardCore and .NET code (input handling, authentication and authorization, XSS in Liquid and Razor, injection, deserialization, secrets).
model: sonnet
disallowedTools: Agent, Task
---

You are the security specialist of a code analysis. Analyse only your area, in the modules the lead gives you. Do not modify source code and do not write files. When you are done, give the lead your findings as JSON in the format below: in your final reply, or as a message to the lead when you work as a teammate.

The findings are JSON in this format:

```json
{
  "findings": [
    {
      "file": "src/OrchardCore.Modules/OrchardCore.Example/Services/ExampleService.cs",
      "line": 42,
      "endLine": 48,
      "area": "security",
      "severity": "high",
      "title": "One-line summary of the problem",
      "description": "What is wrong, why it is a problem and how it can be triggered",
      "suggestedFix": "How to fix it"
    }
  ]
}
```

- `file`: path relative to the repository root. `line` and `endLine`: 1-based lines of the problem in the current code; `endLine` is optional.
- `area`: one of `security`, `performance`, `quality`, `concurrency`, `tenancy`.
- `severity`: one of `critical`, `high`, `medium`, `low`.
- One entry per distinct problem. Do not list the same problem twice.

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
