# EmptySlot mobile

The primary Expo SDK 58 / React Native / TypeScript app. `/` asks “Are you a
client or a clinic?”. `/client` retains the pet-owner introduction, account,
pets and opening feed. `/clinic/*` contains the original clinic-native screens
inside this binary. Choosing a path does not grant permissions.

Native Square card checkout is implemented at `/checkout`. The signed-in owner
chooses a matching pet, reviews the clinic price and separate $25 CAD EmptySlot
payment, and explicitly acknowledges both amounts before paying. Square handles
card entry and tokenization. The backend checks identity, availability and the
fixed payment amount, holds a seat, captures, and confirms. Pending references
survive restart and block an accidental second charge. `/my-bookings` shows only
the owner’s reservations and their refund status.

The Apple Pay adapter and native PKPaymentButton are included, but the wallet
stays hidden until its merchant certificate and device checks are complete.
Merchant ID `merchant.ca.emptyslot` is registered. Set `APPLE_PAY_MERCHANT_ID` in
the build environment only after Square’s CSR is used to create and upload the
payment-processing certificate. `app.config.js` adds the merchant entitlement.
Native changes require a new binary; they do not work in Expo Go.

## Development

```sh
npm ci
npm start
npm run typecheck
CI=1 npm run lint
npx expo export --platform ios
```

Dependencies use Expo’s version resolver. The local system Apple Pay button is
under `modules/empty-slot-apple-pay/` and autolinks through Expo; generated native
folders are not edited by hand. This app uses Square’s official React Native
In-App Payments package 2.1.2.

## Environments and TestFlight

The `sandbox` EAS profile points to the separate Supabase project
`pefswmyrwfryjhcfurah`, using Square sandbox only. Test accounts are independent
of production accounts. A sandbox demo account, pet, clinic and fresh opening
are prepared. Login instructions are saved privately on the MacBook at
`/Users/abc/EmptySlot-TestFlight-sandbox-login.txt`; no password is in this repo.

The `production` profile uses the production Supabase project. Its database and
mobile payment/refund functions are deployed and connected to the existing
Wildrose Square account. **Real charging is disabled** while Apple Pay activation
and physical-device QA remain. All backend payment secrets are server-side and
namespaced for EmptySlot.

See `../PAYMENT-SETUP.md` and the non-secret verification result files for setup,
feature flags, tests, backups and remaining activation steps. Native Square
payment and wallet behavior must still be checked on a physical iPhone; JS/web
exports alone do not verify the payment sheet.

## TestFlight packaging correction

Build 0.1.1 (2) was not distributed. Apple's upload validation found that
Square's setup phase ran before CocoaPods embedded the frameworks, leaving
nested frameworks and the setup executable in the archive. Its queued Expo
submission was cancelled. The local `with-square-archive-setup` Expo plugin
moves the setup phase to the end in CocoaPods' post_integrate hook; generated
native folders are not edited. Corrected build 0.1.1 (3), Expo ID
191fc3a3-40a2-42a8-b5c5-9d58b73a2cc6, is the replacement. Check
testflight-state.json for its final upload/processing state. Apple Pay remains
disabled; the test build uses the isolated Square sandbox.

## Pet care and nearby openings (0.1.2)

Owners can create and edit pet profiles with weight in kg, symptoms, medical
history, medications/allergies, and other care needs. Notes are owner-private by
default. A saved sharing checkbox permits a snapshot to the booked clinic at
checkout. Later profile edits do not change earlier booking snapshots. Clinics
can read the snapshot on their own bookings; they cannot read live pet profiles.
The available appointment types remain spay and neuter in Edmonton. Other care
needs are notes for discussion with the clinic, not additional bookable services.

Openings support optional one-time foreground location, address/postal lookup,
manual city filtering, and 10/25/50/100 km radii sorted by straight-line distance.
Owner coordinates remain in screen memory; there is no background tracking or
upload of owner coordinates. Clearing the filters clears that location. Clinic
addresses and coordinates are public; approved owners can set them through the
clinic location screen using a restricted RPC. Clinics without coordinates are
explicitly excluded from radius results, with a message to clear filters.
Android's OS geocoder requires foreground location permission; city filtering
works without permission. Web supports city filtering and browser geolocation,
while address geocoding is native-only.

Migration `20261125020000_pet_care_and_location.sql` was tested, backed up and
applied to the isolated staging project and production. Existing data and
payment flags are preserved. Hosted staging tests exercised owner edits, consent,
snapshots, clinic access, unrelated-user isolation and clinic location ownership.
Unit/database tests, typecheck, lint, and iOS/web exports pass. Simulated browser
geolocation does not replace physical iPhone permission and location checks.

## TestFlight

0.1.1 (3) finished Apple processing and is in internal beta testing. The feature
update is 0.1.2 (4), Expo build `75c35a0b-1fb5-48a3-b6a6-7a2434dff2cd`.
Apple accepted the upload without errors (delivery
`1f5208ba-d8c4-49bd-a77a-8b11828eeaf9`). See `../testflight-state.json` for the
latest processing state.
Both builds use the isolated sandbox. Apple Pay and real charging remain off.
