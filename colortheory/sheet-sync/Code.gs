/**
 * Iron Yeti Paint Forge ⇄ Google Sheet — two-way sync
 *
 * Paste this whole file into the sheet's Extensions → Apps Script, save, reload the sheet,
 * then use the "Paint Forge" menu → "Set up sync…". It syncs every 5 minutes and on demand.
 *
 * Rules:
 *  - Edit any cell in a paint's row; the change goes to the Forge on the next sync.
 *  - Add a paint: type a Name on an empty row (leave ID blank). The Forge gives it an ID.
 *  - DON'T DELETE PAINTS HERE. Delete them in the Forge (they go to Recently Deleted).
 *    A row deleted here comes back on the next sync, and you'll get a reminder.
 *  - If the same paint changed in both places, the latest edit wins.
 */
const FORGE_URL = 'https://www.zephyr.guru';
const SHEET_NAME = 'Paints';
const HEAD = ['ID', 'Name', 'Brand', 'Line', 'Type', 'Color', 'UPC', 'Pots', 'Fill %', 'Size', 'Unit', 'Keep on hand', 'Notes', 'Edited'];
const KEYS = ['id', 'name', 'brand', 'line', 'type', 'hex', 'upc', 'qty', 'fill', 'size', 'unit', 'keep', 'notes'];
const EDITED_COL = HEAD.length;                      // last column: stamped when a row is edited here
const DELETE_NOTE = 'Don\'t delete paints here. Delete them in the Forge (they go to Recently Deleted) and they drop off this sheet on the next sync. A row deleted here comes back.\n\nID is set by the Forge: leave it blank on a new row.';
const TYPES = ['Base', 'Layer', 'Shade / Wash', 'Contrast', 'Air', 'Metallic', 'Colorshift', 'Dry', 'Technical', 'Primer', 'Ink', 'Acrylic', 'Enamel', 'Lacquer', 'Other'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Paint Forge')
    .addItem('Sync now', 'syncNow')
    .addItem('Set up sync…', 'setup')
    .addSeparator()
    .addItem('Stop automatic sync', 'stopSync')
    .addToUi();
}

// Marks rows you edit by hand so the next sync sends them (script writes don't trigger this).
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== SHEET_NAME) return;
  const r0 = Math.max(2, e.range.getRow()), r1 = e.range.getLastRow();
  if (r1 < 2 || (e.range.getColumn() === EDITED_COL && e.range.getNumColumns() === 1)) return;
  sh.getRange(r0, EDITED_COL, r1 - r0 + 1, 1).setValue(new Date());
}

// Pops a reminder if someone deletes rows on the Paints tab (installable onChange trigger).
function onSheetChange_(e) {
  if (!e || e.changeType !== 'REMOVE_ROW') return;
  const sh = SpreadsheetApp.getActive().getActiveSheet();
  if (!sh || sh.getName() !== SHEET_NAME) return;
  SpreadsheetApp.getActive().toast('Don\'t delete paints here — delete them in the Forge. Deleted rows come back on the next sync.', 'Paint Forge', 10);
}
function ensureChangeTrigger_() {
  if (ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'onSheetChange_')) return;
  ScriptApp.newTrigger('onSheetChange_').forSpreadsheet(SpreadsheetApp.getActive()).onChange().create();
}

function setup() {
  const ui = SpreadsheetApp.getUi();
  const ans = ui.prompt('Paint Forge sync', 'Enter your Forge Master PIN. It is stored privately in this sheet\'s script settings.', ui.ButtonSet.OK_CANCEL);
  if (ans.getSelectedButton() !== ui.Button.OK || !ans.getResponseText().trim()) return;
  PropertiesService.getScriptProperties().setProperty('FORGE_PIN', ans.getResponseText().trim());
  sheet_();
  stopSync();
  ScriptApp.newTrigger('syncNow').timeBased().everyMinutes(5).create();
  ensureChangeTrigger_();
  syncNow();
  ui.alert('Paint Forge sync is on. It runs every 5 minutes, or use Paint Forge → Sync now.');
}

function stopSync() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncNow').forEach(t => ScriptApp.deleteTrigger(t));
}

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME, 0);
  if (sh.getRange(1, 1).getValue() !== 'ID') {
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#1b1d22').setFontColor('#f1cb77');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 90); sh.setColumnWidth(2, 220); sh.setColumnWidth(3, 150); sh.setColumnWidth(13, 260);
    sh.getRange(2, 5, sh.getMaxRows() - 1, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(TYPES, true).setAllowInvalid(true).build());
    sh.getRange(1, EDITED_COL).setNote('Filled in automatically when you edit a row. Cleared after each sync.');
  }
  if (sh.getRange(1, 1).getNote() !== DELETE_NOTE) {
    sh.getRange(1, 1).setNote(DELETE_NOTE);
    sh.getRange(1, 2).setNote(DELETE_NOTE);
  }
  return sh;
}

function syncNow() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const pin = props.getProperty('FORGE_PIN');
    if (!pin) { toast_('Run Paint Forge → Set up sync… first.'); return; }
    const sh = sheet_();
    try { ensureChangeTrigger_(); } catch (e) {}
    const last = sh.getLastRow();
    const values = last > 1 ? sh.getRange(2, 1, last - 1, HEAD.length).getValues() : [];
    const rows = [];
    values.forEach((v, i) => {
      const id = String(v[0] || '').trim(), name = String(v[1] || '').trim(), edited = v[EDITED_COL - 1];
      if (!id && !name) return;
      if (id && !edited) return;                     // unchanged row
      const row = { row: i + 2, id: id, editedAt: edited instanceof Date ? edited.getTime() : Date.now() };
      KEYS.forEach((k, c) => { if (k !== 'id') row[k] = v[c] instanceof Date ? '' : v[c]; });
      if (typeof row.hex === 'number') row.hex = String(row.hex).padStart(6, '0');   // e.g. 123456 typed without #
      rows.push(row);
    });

    const resp = UrlFetchApp.fetch(FORGE_URL + '/api/sheet', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-forge-pin': pin }, payload: JSON.stringify({ rows: rows, sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl() })
    });
    const code = resp.getResponseCode();
    if (code === 401) { toast_('Wrong Forge PIN — run Paint Forge → Set up sync… again.'); return; }
    if (code !== 200) { toast_('Sync failed (' + code + '). Your edits are kept and will retry.'); return; }
    const j = JSON.parse(resp.getContentText());

    // If anything was typed while we were syncing, don't overwrite it: give new rows their IDs,
    // clear the stamps we just sent, and leave the rest for the next sync.
    const nowVals = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues() : [];
    const key = v => JSON.stringify(v.slice(0, EDITED_COL - 1));
    const typedMeanwhile = nowVals.length !== values.length || nowVals.some((v, i) => key(v) !== key(values[i]) || String(v[EDITED_COL - 1]) !== String(values[i][EDITED_COL - 1]));
    if (typedMeanwhile) {
      (j.created || []).forEach(c => { if (c.row) sh.getRange(c.row, 1).setValue(c.id); });
      rows.forEach(r => {
        const now = nowVals[r.row - 2];
        if (now && key(now) === key(values[r.row - 2])) sh.getRange(r.row, EDITED_COL).setValue('');
      });
      props.deleteProperty('LAST_HASH');
      toast_('Saved ' + rows.length + ' edit' + (rows.length === 1 ? '' : 's') + '. Newer typing will sync next round.');
      return;
    }

    // Rewrite the sheet only when something changed (keeps it calm while you work)
    const hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(j.rows)));
    if (!rows.length && hash === props.getProperty('LAST_HASH')) return;
    const out = j.rows.slice().sort((a, b) => String(a.brand).localeCompare(String(b.brand)) || String(a.name).localeCompare(String(b.name)))
      .map(r => KEYS.map(k => r[k] === undefined || r[k] === null ? '' : r[k]).concat(['']));
    if (last > 1) sh.getRange(2, 1, last - 1, HEAD.length).clearContent().setBackground(null).setFontColor(null);
    if (out.length) {
      sh.getRange(2, 1, out.length, HEAD.length).setValues(out);
      const colC = KEYS.indexOf('hex') + 1;
      sh.getRange(2, colC, out.length, 1).setBackgrounds(out.map(r => [/^#[0-9a-f]{6}$/i.test(r[colC - 1]) ? r[colC - 1] : null]))
        .setFontColors(out.map(r => [light_(r[colC - 1]) ? '#111111' : '#ffffff']));
    }
    props.setProperty('LAST_HASH', hash);
    if (rows.length) toast_('Synced ' + rows.length + ' edit' + (rows.length === 1 ? '' : 's') + ' · ' + out.length + ' paints' + (j.skipped && j.skipped.length ? ' · ' + j.skipped.length + ' newer in the Forge' : ''));
  } finally {
    lock.releaseLock();
  }
}

function light_(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!m) return true;
  return (parseInt(m[1], 16) * 299 + parseInt(m[2], 16) * 587 + parseInt(m[3], 16) * 114) / 1000 > 140;
}
function toast_(msg) { try { SpreadsheetApp.getActive().toast(msg, 'Paint Forge', 6); } catch (e) {} }
