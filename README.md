# Skylight connector

Runs [skylight-mcp](https://github.com/chrischall/skylight-mcp) online so Claude
(desktop, web and phone) can read and change our Skylight calendar, lists and chores.
Each person gets a private connector address.

## Railway variables

| Variable | Value |
|---|---|
| `SKYLIGHT_EMAIL` | Skylight login email |
| `SKYLIGHT_PASSWORD` | Skylight password |
| `ACCESS_KEY_JESSICA` | a random key, 24+ letters and numbers |
| `ACCESS_KEY_HUSBAND` | a different random key (optional) |
| `MCP_DATA_DIR` | `/data` |

Attach a **volume** mounted at `/data` so the Skylight login is remembered across restarts.

## Connector address

`https://<your-railway-domain>/mcp/<that person's access key>`

Add it in claude.ai under Settings → Connectors → Add custom connector.
It then shows up in the Claude desktop and phone apps too.

To cut someone off, delete or change their `ACCESS_KEY_...` variable.

## Login code

Skylight sometimes emails a 6-digit code at login. If Claude says a code is
needed, read it from the email and tell Claude the code.
