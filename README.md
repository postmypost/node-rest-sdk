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

Run `npm ci` in this checkout, then install the local package in your
example project using `npm install /path/to/postmypost-node-rest-sdk`.

The existing client uses v4.1. The separate v5 client is generated from
`rest-v5.yaml` with OpenAPI Generator 7.28.0. Start the local Go API and
set `API_TOKEN` to its test token. Override the server URL as shown below.
This example creates a project, updates its publishing settings and sends
an invitation. The local preview captures the email in Mailpit.

```js
import { v5 } from '@postmypost/rest-sdk';

const projects = new v5.ProjectsApi(new v5.Configuration({
  basePath: 'http://127.0.0.1:18090/v5',
  accessToken: process.env.API_TOKEN,
}));
const created = await projects.createProject({ name: 'Preview', timezone_id: 528 });
await projects.updateProject(created.data.id, {
  settings: { publication_time: '12:30:00', hashtag_min: 0, hashtag_max: 3 },
});
const { data: choices } = await projects.getProjectAccessRules(created.data.id, 'en');
const viewPosts = choices.data.find(rule => rule.name === v5.ProjectRuleName.PostProjectPublicationIndex);
if (!viewPosts) throw new Error('View posts is unavailable for this project');
const invitation = await projects.createProjectInvitation(created.data.id, {
  email: 'colleague@example.test',
  rule_names: new Set([viewPosts.name]),
});
const page = await projects.getProjects('id:desc');
const members = await projects.getProjectMembers(created.data.id);
if (members.data.pagination.next) {
  const more = await projects.getProjectMembers(created.data.id, undefined, members.data.pagination.next);
}
```

PATCH preserves omitted settings. Set both hashtag limits to `null` to clear them.
To reorder a project, include both zero-based indices `previous_index` and
`current_index` in the same PATCH. Read settings from the individual project.

The access rules list is specific to the project and caller. Use `'ru'` for
Russian titles or omit the language for English. Display `title` and submit
the selected `name`. Including its `parent_name` would grant broader access.

An invitation with status `pending` awaits signup. A `granted` invitation gives
a registered user immediate access. Only pending invitations can be cancelled.

For the next page, send only `before` with `pagination.next`. To go back, send
only `after` with `pagination.previous`. Keep the project ID in the member list path.
To leave a project, call `projects.removeProjectMember(projectId, userId)`
with your own user ID. Owners must transfer ownership first.

Run the offline test with `npm run build && node --test test/v5-projects.test.js`.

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
