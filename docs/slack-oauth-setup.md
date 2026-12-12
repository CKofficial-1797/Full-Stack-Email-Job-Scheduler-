# Slack OAuth setup

Create a Slack app for the workspace that should receive delivery-limit alerts. In **OAuth & Permissions**, add the bot scope `chat:write` and configure this redirect URL:

```text
http://localhost:4000/api/slack/callback
```

Copy the app's client ID and client secret into `.env` as `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`. Set `SLACK_CALLBACK_URL` to the exact same redirect URL, restart the API, then authenticate with Google and open `GET /api/slack/connect` to authorize the app.

After authorization, choose the target Slack channel with:

```http
PUT /api/slack/default-channel
Content-Type: application/json

{ "channelId": "C0123456789" }
```

The stored bot token is encrypted with `TOKEN_ENCRYPTION_KEY`. Never commit `.env` or expose that key. The application sends at most one rate-limit alert per sender per UTC hour; if Slack is unavailable, email scheduling continues normally.
