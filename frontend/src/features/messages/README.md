# Catalog messages (contact and feedback)

**Owner:** Shared (added with the Catalog contact form). The form sits on the Catalog page, which belongs to Member 1 (Robin Louis Putong).

## Requirements (SRS v1.2)

- **FR-12 Product catalog (public):** visitors can open the catalog without logging in. This adds a way to contact the business or send feedback from it.
- **NFR-5 Privacy (RA 10173):** a visitor's name and contact details are personal data. The form shows a privacy notice, requires consent before sending, and keeps the details only to reply.

## What's on it

| Part | Who sees it | Does |
|---|---|---|
| Contact form (bottom of the Catalog) | Anyone, no login | Sends a message: what it is about (contact or feedback), name, mobile and/or e-mail, the message, and consent. |
| Messages page (Sales menu) | Owner only | Lists the messages, newest first. Marks each as read. Staff and other accounts never see the menu item. |

Each message is saved in `catalog_messages`. The Owner can read and mark them read. Visitors can only send through `submit_catalog_message()`. Both are defined in `supabase/drafts/catalog_messages.sql`.

## Data

- **Sample mode** (no Supabase client): the Messages page shows two made-up messages. The form says messages can't be sent in sample mode.
- **Database mode:** the form and the Messages page say "not available yet" until `catalog_messages.sql` is applied.

## Limits

- The form has no CAPTCHA. The database caps messages at 50 an hour across all visitors, which limits spam but can also block real messages in a busy hour. The number is set in the draft.
- Messages are kept until someone deletes them. There is no delete button yet.
- No newsletter. That needs its own opt-in consent and a way to send, and was left out on purpose.

## Files

- `messageUtils.js`: validation and the record sent to the database (`messageUtils.test.js`).
- `messagesApi.js`: sending, listing and marking read.
- `ContactForm.jsx`: the form on the Catalog (`ContactForm.test.jsx`).
- `MessagesPage.jsx`: the Owner's inbox (`MessagesPage.test.jsx`).
- `messages.module.css`: styles for both.
- `routes.js`: the Messages page, marked `ownerOnly`, so the menu hides it from Staff.
