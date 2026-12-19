/*
 * INCO HSE Portal – settings file
 * ---------------------------------------------------------------
 * This is the ONLY file you need to edit to connect the portal to
 * your own Firebase project. Everything company-specific that is
 * not changed from inside the portal (Settings page) lives here.
 *
 * 1. firebase:  paste the values from Firebase console >
 *               Project settings > General > Your apps > Web app.
 * 2. Leave the rest as it is unless the setup guide tells you to.
 */
window.HSE_CONFIG = {

  // ---- 1. Firebase connection (paste yours here) ----------------
  firebase: {
    apiKey: 'AIzaSyDBFGgopSordehxsgjlmYRdGesCxUcTU_w',
    authDomain: 'inco-hse-portal.firebaseapp.com',
    projectId: 'inco-hse-portal',
    storageBucket: 'inco-hse-portal.firebasestorage.app',
    messagingSenderId: '619872763213',
    appId: '1:619872763213:web:4b4d156e6d0bed06c98b04'
  },

  // Usernames (e.g. dubai.manager) are turned into a sign-in name
  // "dubai.manager@<loginDomain>". No emails are ever sent to it.
  // When IT moves to company emails or Microsoft sign-in, see the IT guide.
  loginDomain: 'hse-portal.local',

  // ---- 2. Branding -------------------------------------------------
  companyName: 'INCO Group',
  portalName: 'INCO HSE Portal',
  departmentName: 'Corporate HSE Department',
  logoFull: 'logo_full.png',   // sidebar logo (light on navy)
  logoIcon: 'logo_icon.png',   // square icon, banner and browser tab

  // ---- 3. Reporting defaults (Corporate can change these in Settings)
  defaultYear: 2026,           // first reporting year
  defaultDeadlineDay: 5,       // monthly upload due on this day of the next month
  templateFile: 'INCO_HSE_Template.xlsx',  // the protected yearly workbook projects download
  templateVersion: 'v3',       // uploads must carry this version in Instructions!C4

  // ---- 4. Starting list of projects --------------------------------
  // Used the first time only. After that, Corporate adds, edits and
  // archives projects in Settings. id: letters, numbers and _ only.
  // type: 'p' = project, 'w' = internal workshop.
  projects: [
    {id: 'Dubai_Workshop', code: 'Dubai Workshop', type: 'w', name: 'INCO Dubai Workshop', loc: 'UAE'},
    {id: 'INI434', code: 'INI434', type: 'p'},
    {id: 'INI436', code: 'INI436', type: 'p'},
    {id: 'INI440', code: 'INI440', type: 'p'},
    {id: 'INI442', code: 'INI442', type: 'p'},
    {id: 'INI445', code: 'INI445', type: 'p', name: 'Ruwais Sulphur Granulation Project (RSGP)', client: 'ADNOC', epc: 'WISON'},
    {id: 'INI447', code: 'INI447', type: 'p'},
    {id: 'INQ428', code: 'INQ428', type: 'p'},
    {id: 'INQ444', code: 'INQ444', type: 'p'},
    {id: 'Duqm_Workshop', code: 'Duqm Workshop', type: 'w', name: 'INCO Duqm Workshop', loc: 'Oman'},
    {id: 'Sohar_Workshop', code: 'Sohar Workshop', type: 'w', name: 'INCO Sohar Workshop', loc: 'Oman'}
  ],

  // ---- 5. Company sign-in (optional, for later) --------------------
  // When company IT approves it, set enabled: true and put your
  // Microsoft 365 tenant ID. Staff then sign in with their company
  // Microsoft account. See the IT guide, section "Company sign-in".
  microsoftSignIn: {
    enabled: false,
    tenantId: ''
  },

  // ---- 6. Developer only -------------------------------------------
  // true = use the local Firebase emulator (for testing on a PC).
  // It is also switched on automatically when the page address ends in ?emulator
  useEmulator: false
};
