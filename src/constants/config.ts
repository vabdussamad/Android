// src/constants/config.ts

// If you're on a real iPhone, set this to your Mac's IP (same Wi-Fi).
// On the Simulator, you can keep "localhost".
const LOCAL_HOST = "localhost";   // or "192.168.1.23"
//const LOCAL_HOST = "192.168.7.211";
const LOCAL_PORT = 8082;          // your local web server port (NOT Metro)
const LOCAL_BASE = `http://${LOCAL_HOST}:${LOCAL_PORT}`;

const PROD_BASE = "https://www.airbik.com";

// Helper: choose base depending on build
export const WEB_BASE = __DEV__ ? LOCAL_BASE : PROD_BASE;
//export const WEB_BASE = PROD_BASE;

// Public URLs used by your app
export const START_URL = `${WEB_BASE}/`;
export const POST_CREATE_URL  = `${WEB_BASE}/secure/additem/postitem.htm`;
export const POST_UPDATE_URL  = `${WEB_BASE}/secure/additem/postitem.htm`;
export const AFTER_POST_SUCCESS_URL = `${WEB_BASE}/secure/myitemlist.htm`;

// Free geocoder
export const NOMINATIM = "https://nominatim.openstreetmap.org/search";
