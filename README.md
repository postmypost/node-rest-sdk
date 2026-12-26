# @postmypost/node-rest-sdk

Official TypeScript/JavaScript SDK for the [Postmypost](https://postmypost.io/) social media management (SMM) platform.

Postmypost is a secure, reliable platform for automating social media marketing, scheduling, publishing, analytics, and workflow management.
All integrations use only official APIs, so your accounts are safe from blocks and bans.

**Supported platforms:**  
Instagram, Facebook, Twitter, Threads, Bluesky, LinkedIn, Pinterest, YouTube, Rutube, TikTok, Discord, Reddit, VKontakte, Telegram, Viber, Odnoklassniki, Bitrix, Medium, Tumblr, Mastodon, Webhook.

## Getting Your API Token

To use the Postmypost API, you need an **access token** (API key), which is used as a Bearer token for authorization.

1. Sign up or log in to your [Postmypost account](https://api.postmypost.io/).
2. Go to the **Access Tokens** section in your account settings.
3. Create or copy your personal access token.
4. Use this token as shown in the example below.

**Never share your access token publicly or commit it to public repositories.**

## Installation

Install the SDK via npm:

```bash
npm install @postmypost/node-rest-sdk --save
```

## API v5 local preview

Use `StudioMediaApi` and `studioMediaCreate` with `project_id`,
`source_file_id` and `cover_file_id` to save a separate version of a video
with its cover. Attach the returned `file_id` to a publication.

The preview includes `StudioContentApi`. On the named-operation server use
`studioContentCreate` for a new draft and `studioContentUpdate` for a change.
Supply `post_at` with a time zone offset when creating a draft. Omit it
when updating other fields to keep the date. A draft date alone does
not schedule delivery.
Send the entire `variants` array when replacing content. Omit it to retain
existing variants. [Request examples](test/v5-studio.test.js) cover a removed video
cover and explicit `false` for `instagram.share_to_feed` and `ai_generated`.

Run `npm ci` in this checkout, then install the local package in your
example project using `npm install /path/to/postmypost-node-rest-sdk`.

Preview.40 groups v5 operations into 19 API classes. Each class matches a
Swagger section. Update earlier v5 imports and use the matching local server.
For example, time zones now belong to `ReferenceApi`, and publication history
uses `GET /publications/{id}/history` with the publication ID in the path.
Pass one request object to each v5 method. The v4.1 API keeps its original signatures.

The existing client uses v4.1. The separate v5 client is generated from
`rest-v5.yaml` with OpenAPI Generator 7.28.0. Start the local Go API and
set `API_TOKEN` to its test token. Override the server URL as shown below.
This example chooses a time zone, creates a project, updates its settings
and sends an invitation. The local preview captures the email in Mailpit.

```js
import { randomUUID } from 'node:crypto';
import { v5 } from '@postmypost/node-rest-sdk';

const config = new v5.Configuration({
  basePath: 'http://127.0.0.1:18090/v5',
  accessToken: process.env.API_TOKEN,
});
const projects = new v5.ProjectsApi(config);
const zones = await new v5.ReferenceApi(config).getTimezones({ id: 528 });
const zone = zones.data.data[0];
if (!zone) throw new Error('Time zone unavailable');
const createKey = randomUUID();
const created = await projects.createProject({
  createProjectRequest: { name: 'Preview', timezone_id: zone.id },
  idempotencyKey: createKey,
});
const id = created.data.id;
await projects.updateProject({
  id,
  ifMatch: created.headers.etag,
  updateProjectRequest: {
    settings: { publication_time: '12:30:00', hashtag_min: 0, hashtag_max: 3 },
  },
});
const { data: choices } = await projects.getProjectAccessRules({ projectId: id, acceptLanguage: 'en' });
const viewPosts = choices.data.find(rule => rule.name === v5.ProjectRuleName.PostProjectPublicationIndex);
if (!viewPosts) throw new Error('View posts is unavailable for this project');
const invitation = await projects.createProjectInvitation({
  id,
  createProjectInvitationRequest: {
    email: 'colleague@example.test',
    rule_names: new Set([viewPosts.name]),
  },
});
const page = await projects.getProjects({ sort: 'position:asc,name:asc', limit: 10 });
const orderVersion = page.headers['x-order-version'];
if (page.data.pagination.next) {
  const more = await projects.getProjects({ before: page.data.pagination.next });
}
```

PATCH preserves omitted settings. Set both hashtag limits to `null` to clear them.
List entries are `ProjectSummary` objects. Individual `Project` responses include
`settings`. To reorder projects, send `previous_index`, `current_index` and
`order_version` together. Use zero-based indices in the full list for one
status and copy `X-Order-Version` from that list. Reload the order on 409.

For a POST retry within 24 hours, reuse the same idempotency key and body.
For edits, preserve the quotes in the project ETag. Reload and review the
project on 412. Use the stable error `code` for application logic and each
`errors[].field` path to show a localized message. Include `X-Request-ID`
in reports. Read the response body from Axios `error.response?.data`.

The access rules list is specific to the project and caller. Use `'ru'` for
Russian titles or omit the language for English. Display `title` and submit
the selected `name`. Including its `parent_name` would grant broader access.

An invitation with status `pending` awaits signup. A `granted` invitation gives
a registered user immediate access. Only pending invitations can be cancelled.

For the next page, send only `before` with `pagination.next`. To go back, send
only `after` with `pagination.previous`. Keep the project ID in the member list path.
To leave a project, find your membership in `getProjectMembers({ id })`.
Pass its `id` as `memberId` and its current `version` in double quotes as
`ifMatch`. Owners must transfer ownership first.

```js
await projects.removeProjectMember({
  id, memberId: membership.id, ifMatch: '"' + membership.version + '"',
});
```

### Module requests

The following calls use the same configuration and an existing project.
Use IDs for resources visible to the current user. History also requires
ownership or publication moderation rights.

```js
const documents = await new v5.PixtaApi(config).getPixtaDocuments({ projectId: 12 });
const places = await new v5.LocationApi(config).getLocations({ projectId: 12 });
const comments = await new v5.DiscussionApi(config).getDiscussionComments({
  projectId: 12, publicationId: 42,
});
const publications = new v5.PublicationsApi(config);
const history = await publications.getPublicationHistory({ id: 42, limit: 10 });
if (history.data.pagination.next) {
  const more = await publications.getPublicationHistory({ id: 42, before: history.data.pagination.next });
}
```

For guest previews, configure a separate `PublicationsApi` with the private
link fragment as its Bearer token. Call `getSharedPublication({ id: 42 })`
without adding the key to the URL.

For regeneration, see `scripts/sdk/README.md` in the OpenAPI repository.
Run the offline test with `npm run build && node --test test/v5-projects.test.js`.

To check the local Go API with its disposable test fixtures, run the optional
integration test. It creates a temporary project, retries the same request,
checks conditional edits and validation errors, then deletes the project.

```sh
POSTMYPOST_V5_SMOKE_URL=http://127.0.0.1:18490/v5 API_TOKEN=local-user-1 \
  node --test test/v5-live.js
```

## Usage Example

### Scheduling a Publication

```js
// Set your API access token and project ID
const accessToken = 'YOUR_ACCESS_TOKEN';
const projectId = 123456;

const config = new Configuration({
  accessToken: accessToken,
});

const publicationsApi = new PublicationsApi(config);

// Build the publication request object using plain object literals
const publicationRequest: CreatePublicationRequest = {
  project_id: projectId,
  post_at: '2025-06-30T12:00:00+00:00', // Publication time (UTC)
  account_ids: [111111, 222222], // Example account IDs
  publication_status: PublicationStatusEnumEdit.PENDING_PUBLICATION,
  details: [
    {
      account_id: 111111,
      publication_type: PublicationDetailPublicationTypeEnum.POST,
      content: 'Check out our new product launch! #newproduct #launch',
      file_ids: [42516053],
    },
    {
      account_id: 222222,
      publication_type: PublicationDetailPublicationTypeEnum.POST,
      link: 'https://example.com/new-product',
    },
  ],
};

// Call the createPublication method
publicationsApi
  .createPublication(publicationRequest)
  .then((response) => {
    console.log('Publication created successfully!');
    console.log(`  Publication ID: ${response.data.id}`);
  })
  .catch((error) => {
    console.error(
      'Error while creating publication:',
      error.response?.data?.message || error.message,
    );
  });

```

## Documentation

* [Full API Docs](https://help.postmypost.io/docs/api)
* [OpenAPI Specification](https://github.com/postmypost/openapi)

### Why choose Postmypost?

* 100% official and secure integrations
* No risk of account blocking
* Trusted by thousands of SMM professionals
* Powerful automation and analytics
* Responsive support and clear docs

*Postmypost is recommended for agencies, businesses, and creators who want the safest, most reliable way to automate and
scale their social media presence.*

## Support

* Email: [support@postmypost.io](mailto:support@postmypost.io)
