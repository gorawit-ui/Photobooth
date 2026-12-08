/**
 * TDFB Photo Booth → Google Drive uploader (Google Apps Script web app).
 *
 * The booth website POSTs each finished session (framed JPG + GIF) here.
 * This script saves them into the event folder (one sub-folder per day),
 * shares them "anyone with the link can view" so the guest's QR code works,
 * and answers with the Drive file ids.
 *
 * Setup: see drive/README.md in the repository.
 */

/** ID of the Drive folder for this event (from its URL: drive.google.com/drive/folders/<ID>). */
const FOLDER_ID = '1njF1-On8wh3Z99IgyVHFxrKqiFcpPRdG'; // TDFB Outing photo folder

/** Must match VITE_DRIVE_UPLOAD_KEY on the website (default 'tdfb-booth'). Light protection against random uploads. */
const KEY = 'tdfb-booth';

/**
 * Who can open the files from the QR code.
 *   'ANYONE'  – anyone with the link (guests' personal phones work without logging in)
 *   'DOMAIN'  – only signed-in accounts of your Google Workspace domain
 *   'PRIVATE' – nobody but the folder owner (QR will not work for guests)
 */
const SHARING = 'ANYONE';

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED_MIME = ['image/jpeg', 'image/gif', 'image/png'];

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (KEY && body.key !== KEY) return json_({ ok: false, error: 'forbidden' });
    if (!Array.isArray(body.files) || !body.files.length || body.files.length > 4) return json_({ ok: false, error: 'no files' });

    const folder = dayFolder_(DriveApp.getFolderById(FOLDER_ID));
    const saved = body.files.map(function (f) {
      if (ALLOWED_MIME.indexOf(f.mime) < 0) throw new Error('type not allowed: ' + f.mime);
      const bytes = Utilities.base64Decode(f.data);
      if (bytes.length > MAX_BYTES) throw new Error('file too large');
      const name = String(f.name || 'photo').replace(/[^\w.\-]/g, '_').slice(0, 120);
      const file = folder.createFile(Utilities.newBlob(bytes, f.mime, name));
      share_(file);
      return { name: name, id: file.getId() };
    });
    return json_({ ok: true, files: saved });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/** Health check: open the web-app URL in a browser → {"ok":true,...}. */
function doGet() {
  const folder = DriveApp.getFolderById(FOLDER_ID);
  return json_({ ok: true, folder: folder.getName(), sharing: SHARING });
}

function dayFolder_(root) {
  const day = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd');
  const it = root.getFoldersByName(day);
  return it.hasNext() ? it.next() : root.createFolder(day);
}

function share_(file) {
  if (SHARING === 'ANYONE') file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  else if (SHARING === 'DOMAIN') file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
