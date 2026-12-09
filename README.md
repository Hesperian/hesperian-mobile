# Hesperian Application Library

A javascript library for Hesperian's mobile applications.

Hesperian Mobile applications are html/javascript applications packaged as mobile applications via [Cordova](https://cordova.apache.org/). See the [Hesperian Mobile Example Application](https://github.com/hesperianit/hesperian-mobile-example) for a sample.

## Features

### Google Analytics

#### Custom Events

Custom attributes must be configured in Firebase Analytics "Custom Definitions"

Common attributes for all events:
* `locale` - current language
* `pageId` - current page id

Events:
* `external` - external event
 * `href` - what was opened
* `socialsharing` or custom event name via `data-ga-event` parameter
 * `file` - file name of shared file
 * `url` - shared url
 * `completed` - success or failure
 * `app` - which app was used to share
* `menu` - sidepanel menu opened
 * `side` - `left` or `right` side

## Authoring

See [AUTHORING.md](docs/AUTHORING.md).

## Technical Stack

### Javascript Application

* [Framework7](https://framework7.io/) - [v8](https://framework7.io/)
* [Vite](https://vite.dev/)
  * [Sass](https://sass-lang.com/)


### Mobile Native Application

 * [Cordova](https://cordova.apache.org/)
   * [cordova-plugin-firebase-analytics](https://github.com/chemerisuk/cordova-plugin-firebase-analytics)
   * [cordova-plugin-inappbrowser](https://cordova.apache.org/docs/en/latest/reference/cordova-plugin-inappbrowser/)
   * [cordova-plugin-statusbar](https://github.com/apache/cordova-plugin-statusbar)

## Mobile Device Support

* Android 4.4 (SDK 19) and greater
* iOS 11.0 and greater

# Install

To build locally, you need OS X

## Development Environment
### XCode

### Android Studio
AVD

## Cordova

https://cordova.apache.org/docs/en/latest/guide/cli/index.html

* npm install -g cordova
* sudo gem install cocoapods
* pod setup
* brew update
* brew upgrade node
* brew install gradle
* brew install rvm

export PATH=/Users/$USER/Library/Android/sdk/tools:$PATH
export PATH=/Users/$USER/Library/Android/sdk/tools/bin:$PATH
export PATH=/Users/$USER/Library/Android/sdk/platform-tools:$PATH

## Library Release

From an up-to-date, committed `master`:

* `make release` (or `make release BUMP=minor` / `BUMP=major`)

This runs the tests, then `npm version` (commits the bumped version and creates
the `vX.Y.Z` tag) and `git push --follow-tags`. Pushing the tag runs the
`.github/workflows/release.yaml` action, which creates the GitHub release and
moves the `vX.Y.X` tag to the new version.

Apps depend on the moving minor-version tag, so they get new patch releases
without changing `package.json`:

`"hesperian-mobile": "git+https://github.com/hesperianit/hesperian-mobile.git#v5.3.X"`

To pick up a new release, update the apps' `package-lock.json` files with
`make update-hesperian-mobile` in the development workspace
(hesperian-mobile-development). A minor or major release also needs the apps'
`package.json` changed to the new `vX.Y.X` tag.

## Addition Information

* [HOWTO_CREATE_NEW_APP.md](docs/HOWTO_CREATE_NEW_APP.md)
* [HOWTO_DO_A_RELEASE.md](docs/HOWTO_DO_A_RELEASE.md)
* [HOWTO_UPDATE_IOS_SIGNING_KEY.md](docs/HOWTO_UPDATE_IOS_SIGNING_KEY.md)


# TODO

* Fully automate Cordova multi-language device resources
* Default / overrideable theme.scss
* android-packageName - automate setting this if needed (replacing '-' with '_' from id)
* Fully script language support (create cordova language resources for app name)

# To Watch

## Update Framework7 Library

[Framework7 v5](https://blog.framework7.io/framework7-v5-679176716faa). We are on v3, and v4 and v5 require css custom properties support, which is not native for our targets, so we would need a polyfill.

### Advantages

Potential Advantages:
* Calendar now has intl support - should support local settings for date names, though it will still be gregorian.

### Disadvantages

This would I think mean Mobile device support:
* Android 5.0 (SDK 21) and greater
* iOS 9.2 and greater

##

# Local Development

## Mobile App Build

### Environment

You must have a `cordova/private` directory with private files for the build:
* `GoogleService-Info.plist`
* `google-services.json`
* `android.keystore`

And also key to unlock keystore:
`export CORDOVA_SIGNING_PASSPHRASE="xxxxxxxx"`

### Running

To emulate android
* make sure emulator is running to pick up correct device: `Android Studio -> Tools -> AVD's`
* `make emulate-android`

Or
* `make extract_apk`
* `emulator -list-avds`
* `emulator -avd XXX`
* `chrome://inspect/#devices` to debug

OS X Mac Silicon:
`arch -xarm64 open -a XCode`

### Pushing lib code

rsync -avu --delete --exclude=node_modules --exclude=.git ./ ../hesperian-mobile-XXX/node_modules/hesperian-mobile

## Accessibility Testing

The library includes automated accessibility testing using [axe-core](https://github.com/dequelabs/axe-core) and [Playwright](https://playwright.dev/).

### Setup

Apps using this library need to:

1. Install test dependencies in `package.json`:
```json
"devDependencies": {
  "playwright": "^1.49.0",
  "@axe-core/playwright": "^4.10.0"
}
```

2. Install Chromium for Playwright: `npx playwright install chromium`

3. Run `make libsync` to sync the library (which includes the test script)

That's it! No app-specific scripts or package.json scripts needed.

### Usage

The shared makefile provides two targets:

```bash
# Test English locale, all pages
make test-a11y

# Test all locales, all pages
make test-a11y-all
```

You can also run the script directly with custom options:

```bash
# Test specific pages
hesperian-test-accessibility --pages=calculator,FAQ

# Test specific locale
hesperian-test-accessibility --locale=es

# Combine options
hesperian-test-accessibility --locale=es --pages=calculator
```

### Output

Tests generate two reports in `build/reports/accessibility/`:
- `accessibility-results.json` - Detailed JSON results
- `accessibility-report.html` - Human-readable HTML report
