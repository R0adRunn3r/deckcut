# Security

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private reporting instead: on the repository's **Security** tab, choose **Report a vulnerability**.

Include what you found, how to reproduce it, and what it allows. You will get an answer within a few days.

## Scope

- The web app (`client/`) and the site at https://deckcut.app.
- The relay (`relay/`, `shared/relay/`), which fetches pictures and card lists from a fixed list of sources on the app's behalf.

The server in `server/` is a development and desktop helper; it is not part of the public site.

Only the latest release is supported.
