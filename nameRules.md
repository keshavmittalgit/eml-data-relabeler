# EML Test File Naming Rules

The automated test script (`test_all_emls.ts`) relies on the filename of the `.eml` files to know what assertion to run and what value to expect. 

When adding new `.eml` test files, you **must** adhere to the following naming convention:

```text
service__type-expectedvalue.eml
```

### Components
1. **`service`**: The lowercase name of the service (e.g., `amazon`, `netlify`, `notion`).
2. **`__`**: Double underscore separator.
3. **`type`**: The type of extraction expected. Must be either `otp` or `link`.
4. **`-`**: Single dash separator.
5. **`expectedvalue`**: The expected value to assert against.
   - For **OTP** (`otp`): This is the exact code expected (e.g., `123456`), or `none` if the email is a negative test case that contains no OTP.
   - For **Magic Links** (`link`): This is a substring of the expected URL, or `none` if no link should be extracted. **Important:** Any `/` characters in the expected URL must be replaced with `__` (double underscore) in the filename.

### Examples

**OTP Example:**
`amazon__otp-897949.eml`
- Service: `amazon`
- Type: `otp`
- Expected: `897949`

**Magic Link Example:**
`netlify__link-app.netlify.com__password-reset.eml`
- Service: `netlify`
- Type: `link`
- Expected substring: `app.netlify.com/password-reset` (Note how `/` becomes `__`)

**Another Magic Link Example:**
`github__link-github.com__login__oauth.eml`
- Service: `github`
- Type: `link`
- Expected substring: `github.com/login/oauth`

**Magic Link Location Approval Example:**
`parsec__link-kessel-api.parsec.app__public__ip-confirm.eml`
- Service: `parsec`
- Type: `link` (asserting the location link is extracted)
- Expected: `kessel-api.parsec.app/public/ip-confirm`

**Negative (No OTP/Link) Example:**
`service__otp-none.eml` or `service__link-none.eml`
- Expected: `none` (asserts that the extractor returns `null` for this email type)
