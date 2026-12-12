# Google OAuth setup

The API uses Passport's Google OAuth 2.0 strategy. Authentication is intentionally unavailable until all three values below are configured.

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project.
2. Configure the OAuth consent screen, including the test users needed during development.
3. Create an OAuth client of type **Web application**.
4. Add this authorized redirect URI for local development:

   ```text
   http://localhost:4000/auth/google/callback
   ```

5. Copy `.env.example` to `.env` and set:

   ```dotenv
   SESSION_SECRET=<a-random-secret-at-least-32-characters-long>
   GOOGLE_CLIENT_ID=<Google-client-ID>
   GOOGLE_CLIENT_SECRET=<Google-client-secret>
   GOOGLE_CALLBACK_URL=http://localhost:4000/auth/google/callback
   ```

6. Start the infrastructure with `docker compose up -d`, then start the API with `pnpm dev:api`.
7. Visit `http://localhost:4000/auth/google` and complete the Google consent flow. A successful callback creates or updates the local user record and redirects to `WEB_ORIGIN`.

The API requests only the `profile` and `email` scopes. The user session is stored in PostgreSQL and is sent as an HTTP-only, same-site cookie. In production, serve the API over HTTPS so the cookie's `secure` flag can be used.
