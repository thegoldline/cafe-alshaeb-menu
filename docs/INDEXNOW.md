# IndexNow for the public menu

The scope is the GitHub Pages project at `https://thegoldline.github.io/cafe-alshaeb-menu/`. The project has one independently addressable menu page. Category navigation and item dialogs do not have their own indexable URLs.

- `deploy.yml` adds a scoped UTF-8 key file and a deployment SHA plus content fingerprint to the static artifact. `INDEXNOW_KEY` is stored as a repository Actions secret. The ownership file is publicly retrievable for protocol verification and is unlinked.
- `scripts/indexnow-content.mjs` fingerprints the ordered public menu, photos referenced by that menu, and visible venue details. Hidden items, source photography references, styling, and Git commit identifiers are outside the fingerprint. Update this projection when the app starts displaying a new public content field.
- `indexnow.yml` runs separately after a successful production Pages deployment. It verifies the deployed revision, proof, public URL, and indexing directives before reserving the fingerprint in `indexnow/state` and submitting one canonical deployment URL at most. The first observation only establishes a baseline. A repeated deployment of the same content sends nothing.
- The sender submits to the global IndexNow endpoint. It records each HTTP status and bounds network, 429 and 5xx retries to three attempts, respecting `Retry-After` within the workflow window. A reserved revision is not replayed after an exhausted or ambiguous send. Check the workflow log for the result.
- Removing an item is a change to the menu page. Decommissioning the entire Pages site is outside this workflow, which only runs on successful deployments. Any separate removal notification requires evidence that the page was indexed and now returns a permanent removal response.
- To disable the worker, remove the `INDEXNOW_KEY` Actions secret. To remove the integration and its public verification files, revert its commit and let Pages deploy. Preserve the state branch if restoring the integration later.

Run the local sender checks with `node --test scripts/indexnow.test.mjs`. [Official IndexNow protocol](https://www.indexnow.org/documentation) · [Official FAQ](https://www.indexnow.org/faq)
