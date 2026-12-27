# MANFESS mobile

An Expo / React Native companion app for the MANFESS Evening School portal. It
provides a native, role-aware portal for dashboards, student and teacher
directories, ID cards, classes and subjects, mark entry, attendance, timetables,
report and class lists, student promotion, fees, payroll, and school settings.
Mark entry supports the 1st and 2nd sequences, with other term sequence pairs
also available.

The MANFESS Gallery is available to every signed-in role. Administrators can
publish, edit, and remove photo and video posts; uploads use the same Cloudinary
cloud and unsigned preset as the web app. Admins can select up to 20 media
items in one upload; each becomes its own gallery moment. The sign-in screen
rotates through gallery photos and video covers. Set `JWT_SECRET` on the
backend for gallery access tokens, or the backend uses its private MongoDB
connection string. See `../../manfess-back/GALLERY_SETUP.md` for details.

Report Cards includes First, Second, Third, and Annual term filters. Preview an
individual report or a class bundle before printing or saving it as PDF.
Android lets you choose a folder for the PDF, iOS opens the share sheet, and web
downloads the PDF directly. Print opens the system or browser print dialog.
The supplied MANFESS crest is used throughout the app, on student ID cards and
report PDFs, and as the app icon and splash artwork.

## Run

```sh
npm install
npm start
```

Scan the QR code with Expo Go, or run `npm run android` / `npm run ios` with a
configured native development environment.

The app uses `https://manfess-back-akyo.onrender.com/api` by default. To use
another backend, set `EXPO_PUBLIC_API_URL` in the Expo environment to the API
base URL, including `/api`.

When testing against a computer running the backend, use that computer's LAN IP
address in `EXPO_PUBLIC_API_URL` rather than `localhost` when connecting from a
phone.

Signed-in users are stored with Expo SecureStore. Unsubmitted mark drafts are
kept on-device with AsyncStorage and removed after a successful server save.

Staff accounts without an email are prompted to link a verified Google email
before continuing. Configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on
the backend, and route the configured OAuth callback URL to that service. See
`../../manfess-back/GALLERY_SETUP.md` for the callback and deployment details.

The Students directory can take a student photo with the device camera or
choose one from the photo library, upload it to Cloudinary, and display it in
student records and ID cards. Camera and photo-library access are requested
only when needed. The app uses the same public
Cloudinary cloud and unsigned upload preset as the web app by default; set
`EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME` and
`EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET` to override them.

## Screen files

Portal pages live in `src/screens`, with a dedicated file for each route. Shared
directory, timetable, and academic-list layouts are kept in view files; reusable
portal controls and data helpers are in `PortalUi.tsx`.
