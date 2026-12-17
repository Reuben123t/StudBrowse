# StudBrowse
A prototype family browser with category rules and a Telegram-backed service.

## Setup
Install Node.js 22 or newer, then run `npm install` and `npm test`.

Copy `.env.example` to `.env` in the repository root. Register your own Telegram application at https://my.telegram.org and supply its API ID and hash. Create a private Telegram channel and set TELEGRAM_CHANNEL to its identifier or username. Generate a 32-byte hex STORAGE_KEY with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep a secure backup of the key.

Run `npm run login -w @studbrowse/api` to authorize the owner account and obtain TELEGRAM_SESSION. Store it in your server secrets. Never commit credentials or share login codes. Run `npm start` to start the service. Parent controls are at /manage/ on the service address. Create an account, generate a pairing code, then run `npm run desktop` and pair the browser.

## Storage
The owner setup page is available at `/owner` on the API service. Set
`OWNER_PASSWORD` and a stable 32-byte hex `STORAGE_KEY` in server secrets.
After unlocking, enter the Telegram API ID, API hash, phone number and private
channel identifier. Complete Telegram's code and optional two-step password
challenge. The resulting session is encrypted in `OWNER_CONFIG_PATH`.

For Railway, mount a persistent volume and set `OWNER_CONFIG_PATH` to a file
on that volume. Enable HTTPS and set `NODE_ENV=production`. Keep the storage
key backed up separately. The public Vercel site does not host this setup page.
Use a strong unique owner password and rotate it if shared.

GramJS connects to the owner's private channel. The service encrypts its state with AES-256-GCM before sending snapshots. Use a dedicated channel and a single service replica. Telegram is a file store and has latency, rate limits and account restrictions. Keep independent encrypted backups and protect the storage key. This prototype stores account hashes, device tokens as hashes, policies and consented activity in encrypted snapshots. It is unsuitable for public child-data collection until security, consent, deletion and recovery have been independently reviewed.

## Deployment
Deploy the service on Railway with the root start command `npm start` and the environment variables above. Use exactly one replica. Deploy the static public site to Vercel using the included vercel.json. Desktop and Android binaries must be built and released before download links are enabled.

## Browser builds
Run `npm run package -w @studbrowse/desktop -- --win` on Windows or
`npm run package -w @studbrowse/desktop -- --mac` on macOS.
Install Android SDK 36, JDK 17 and Gradle 8.14.3, then run
`gradle -p apps/android assembleDebug`. GitHub Actions builds all three
platforms and uploads artifacts. Production signing requires your own
platform certificates and Android release keystore.

Pair browsers using a code from `/manage/` and set a local parent PIN.
Set `BRAVE_SEARCH_KEY` in the API environment to enable traditional web
search. Search queries are sent to Brave when used.

## Release limitations
Category lists are curated and incomplete. Google Search is blocked when
AI restrictions are on. Filtering applies inside StudBrowse only. Offline
devices retain cached policies until they reconnect. Windows installers
and Android debug APKs are development builds. macOS needs a macOS build
runner and signing for distribution. Live Telegram authorization,
end-to-end device testing and an independent children's privacy and
security review are required before public use.
Tele2Drive informed the Telegram connection approach. StudBrowse is an independent implementation.


