const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage, session } = require('electron');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { buildCsp, buildApiOrigins, buildDevOrigins } = require('./electron-csp.cjs');

// إصلاح الشاشة السوداء الناتجة عن تعطل الـ GPU على بعض أجهزة ويندوز
app.disableHardwareAcceleration();

// Windows attributes notifications/toasts to an AppUserModelID. Without it the
// desktop notification appears as "electron.app.Electron" (or not at all).
// Must match package.json build.appId.
if (process.platform === 'win32') {
  app.setAppUserModelId('com.salonmanagement.pro');
}

let mainWindow;
let backendProcess = null;
let backendReady = false;
let externalDataDir = null;
let logFilePath = null;
const earlyLogs = [];

function writeLog(level, ...args) {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map(a => {
    try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); }
  }).join(' ')}`;
  try {
    if (level === 'ERROR') console.error(line);
    else console.log(line);
  } catch {}
  if (logFilePath) {
    try { fs.appendFileSync(logFilePath, line + '\n', 'utf8'); } catch {}
  } else {
    earlyLogs.push(line);
    if (earlyLogs.length > 200) earlyLogs.shift();
  }
}
const log = (...a) => writeLog('INFO', ...a);
const logErr = (...a) => writeLog('ERROR', ...a);

// A broken stdout/stderr pipe (the parent shell closed) must never become an
// uncaughtException loop: writeLog writes to console, the pipe errors again,
// the crash handler logs again, and electron.log balloons (seen at ~900 MB).
try { process.stdout.on('error', () => {}); } catch {}
try { process.stderr.on('error', () => {}); } catch {}

let inCrashHandler = false;
process.on('uncaughtException', (err) => {
  if (inCrashHandler) return;
  inCrashHandler = true;
  try {
    logErr('uncaughtException:', err && err.stack || err);
  } catch {}
  inCrashHandler = false;
});

// Single instance: يمنع تشغيل نسختين تتصارعان على البورت وقاعدة البيانات
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// ========== المجلد الخارجي بره المشروع ==========
function getExternalDataDir() {
  if (process.env.SALON_DATA_DIR) return path.resolve(process.env.SALON_DATA_DIR);
  if (process.env.SALON_EXTERNAL_DIR) return path.resolve(process.env.SALON_EXTERNAL_DIR);

  if (app.isPackaged) {
    try {
      const exeDir = path.dirname(app.getPath('exe'));
      // الهيكل: SalonPro_External/{app/SalonPro.exe, Data, updates, logs, backups}
      const externalRoot = path.resolve(exeDir, '..');
      if (fs.existsSync(path.join(externalRoot, 'Data'))) return externalRoot;
      if (fs.existsSync(path.join(exeDir, '..', 'SalonPro_External', 'Data')))
        return path.resolve(exeDir, '..', 'SalonPro_External');
      return path.join(exeDir, 'SalonProData');
    } catch {}
  }

  try {
    const projectRoot = path.resolve(__dirname, '..');
    const parent = path.resolve(projectRoot, '..');
    const chosen = path.join(parent, 'SalonPro_External');
    if (fs.existsSync(chosen)) return chosen;
    const legacy = path.join(parent, 'SalonPro_External_Data');
    if (fs.existsSync(legacy)) return legacy;
    return chosen;
  } catch {}

  try {
    return path.join(app.getPath('documents'), 'SalonProData');
  } catch {
    return path.join(process.cwd(), 'SalonProData');
  }
}

function setupFileLogging(logsDir) {
  try {
    if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
    logFilePath = path.join(logsDir, 'electron.log');
    if (earlyLogs.length) {
      fs.appendFileSync(logFilePath, earlyLogs.join('\n') + '\n', 'utf8');
      earlyLogs.length = 0;
    }
    log('Log file:', logFilePath);
    log('isPackaged:', app.isPackaged, 'version:', app.getVersion());
  } catch (e) {
    console.error('setupFileLogging failed', e);
  }
}

function ensureExternalDataStructure() {
  externalDataDir = getExternalDataDir();
  // ملاحظة: مجلد البيانات على القرص اسمه Data (كابيتال) — نستخدم نفس الاسم
  const dataDir = path.join(externalDataDir, 'Data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const invoicesDir = path.join(dataDir, 'generated_invoices');
  const receiptsDir = path.join(dataDir, 'generated_receipts');
  const backupsDir = path.join(externalDataDir, 'backups');
  const logsDir = path.join(externalDataDir, 'logs');
  const updatesDir = path.join(externalDataDir, 'updates');

  [externalDataDir, dataDir, uploadsDir, invoicesDir, receiptsDir, backupsDir, logsDir, updatesDir].forEach(d => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });
  ["business", "products", "services", "employees", "invoices", "documents", "profiles", "expenses"].forEach(sub => {
    const p = path.join(uploadsDir, sub);
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
  });

  setupFileLogging(logsDir);

  // تنظيف بقايا قديمة: Data/data الزائد (كان يُنشأ بالاسم الصغير سابقاً)
  try {
    const staleNested = path.join(dataDir, 'data');
    if (fs.existsSync(staleNested) && fs.statSync(staleNested).isDirectory()) {
      const entries = fs.readdirSync(staleNested);
      let moved = 0;
      for (const e of entries) {
        const src = path.join(staleNested, e);
        const dest = path.join(dataDir, e);
        if (!fs.existsSync(dest)) {
          try { fs.renameSync(src, dest); moved++; } catch {}
        }
      }
      const left = fs.readdirSync(staleNested);
      if (left.length === 0) {
        fs.rmdirSync(staleNested);
        log('Removed stale nested dir:', staleNested, `moved=${moved}`);
      } else {
        log('Stale nested dir kept (has unique files):', staleNested, left);
      }
    }
  } catch (e) { logErr('stale dir cleanup failed', e && e.message); }

  try { migrateLegacyData(externalDataDir, dataDir, uploadsDir); } catch (e) { logErr('[Migrate] failed', e && e.message); }

  log('[External] root:', externalDataDir);
  log('[External] data:', dataDir);
  log('[External] uploads:', uploadsDir);
  return { externalDataDir, dataDir, uploadsDir, invoicesDir, receiptsDir, backupsDir, logsDir, updatesDir };
}

function migrateLegacyData(externalDataDir, dataDir, uploadsDir) {
  const projectRoot = path.resolve(__dirname, '..');
  const parent = path.resolve(projectRoot, '..');
  const legacyUploads = [
    path.join(projectRoot, 'uploads'),
    path.join(projectRoot, 'backend', 'uploads'),
    path.join(parent, 'uploads'),
  ];
  const legacyDbs = [
    path.join(projectRoot, 'salon_pro.db'),
    path.join(projectRoot, 'backend', 'salon_pro.db'),
    path.join(projectRoot, 'backend', 'salon.db'),
    path.join(projectRoot, 'backend', 'app.db'),
  ];
  const legacyInvoices = [
    path.join(projectRoot, 'backend', 'generated_invoices'),
    path.join(projectRoot, 'generated_invoices'),
  ];

  const destDb = path.join(dataDir, 'salon_pro.db');
  if ((!fs.existsSync(destDb) || fs.statSync(destDb).size === 0)) {
    for (const ldb of legacyDbs) {
      if (fs.existsSync(ldb) && fs.statSync(ldb).size > 0) {
        fs.copyFileSync(ldb, destDb);
        log(`[Migrate] DB ${ldb} -> ${destDb}`);
        if (fs.existsSync(ldb + '-wal')) try { fs.copyFileSync(ldb + '-wal', destDb + '-wal'); } catch {}
        if (fs.existsSync(ldb + '-shm')) try { fs.copyFileSync(ldb + '-shm', destDb + '-shm'); } catch {}
        break;
      }
    }
  }

  for (const legacy of legacyUploads) {
    if (!fs.existsSync(legacy)) continue;
    if (path.resolve(legacy) === path.resolve(uploadsDir)) continue;
    const subs = fs.readdirSync(legacy, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
    for (const sub of subs) {
      const srcSub = path.join(legacy, sub);
      const destSub = path.join(uploadsDir, sub);
      if (!fs.existsSync(destSub)) fs.mkdirSync(destSub, { recursive: true });
      const files = fs.readdirSync(srcSub);
      for (const f of files) {
        const src = path.join(srcSub, f);
        const dest = path.join(destSub, f);
        if (!fs.existsSync(dest) && fs.statSync(src).isFile()) {
          try { fs.copyFileSync(src, dest); } catch {}
        }
      }
    }
  }

  const destInvoices = path.join(dataDir, 'generated_invoices');
  if (!fs.existsSync(destInvoices)) fs.mkdirSync(destInvoices, { recursive: true });
  for (const lp of legacyInvoices) {
    if (!fs.existsSync(lp)) continue;
    if (path.resolve(lp) === path.resolve(destInvoices)) continue;
    const files = fs.readdirSync(lp);
    for (const f of files) {
      const src = path.join(lp, f);
      const dest = path.join(destInvoices, f);
      if (!fs.existsSync(dest) && fs.statSync(src).isFile()) {
        try { fs.copyFileSync(src, dest); } catch {}
      }
    }
  }
}

// ========== الباك إند ==========
// electron-builder copies the whole ../backend tree (extraResources) to
// resources/backend, so the PyInstaller output lands at
// resources/backend/dist/backend.exe -- the FIRST candidate below. Missing
// that path made packaged launches fall back to `python`, which ENOENTs in a
// packaged environment, leaving no backend and a 45s invisible wait.
function backendExeCandidates() {
  return [
    path.join(process.resourcesPath, 'backend', 'dist', 'backend.exe'),
    path.join(process.resourcesPath, 'app', 'backend', 'backend.exe'),
    path.join(process.resourcesPath, 'backend', 'backend.exe'),
    path.join(path.dirname(app.getPath('exe')), 'backend', 'dist', 'backend.exe'),
    path.join(path.dirname(app.getPath('exe')), 'backend', 'backend.exe'),
  ];
}

function findBackendExe() {
  for (const candidate of backendExeCandidates()) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function getBackendPath() {
  if (app.isPackaged) {
    const exe = findBackendExe();
    if (exe) {
      const dir = path.dirname(exe);
      return path.basename(dir) === 'dist' ? path.dirname(dir) : dir;
    }
    return path.join(process.resourcesPath, 'backend');
  }
  return path.join(__dirname, '..', 'backend');
}

function waitForBackend(timeoutMs = 45000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const req = http.get('http://127.0.0.1:8000/', (res) => {
        res.resume();
        log('Backend health OK, status:', res.statusCode);
        resolve(true);
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          logErr('Backend health check timed out');
          resolve(false);
        } else {
          setTimeout(tick, 1000);
        }
      });
      req.setTimeout(3000, () => { try { req.destroy(); } catch {} });
    };
    tick();
  });
}

// ========== أسرار أول تشغيل (first-run secrets) ==========
// The packaged app ships without a .env: electron-builder's extraResources
// filter excludes "**/.env" and "**/.env.*", and build-portable.ps1 deletes
// the same files. The backend requires SECRET_KEY and FIRST_SUPERUSER_PASSWORD
// at import time (backend/app/core/config.py:36 and :96), so a packaged
// launch died with a pydantic ValidationError before the API bound :8000.
//
// The policy -- where the secret lives, that it is never rotated, that the
// owner password is surfaced exactly once -- lives in
// ./electron-first-run-secrets.cjs.
//
// The module is required defensively: a packaging mistake has to be reported
// clearly, not crash the shell before a window exists.
//
// It is NOT optional in a packaged build, though. The packaged backend has no
// .env and cannot boot without a provisioned SECRET_KEY, and the updater
// compares versions with the module's numeric comparison -- so a package
// without it cannot start AND can never be updated. The package assertions
// (tools/release/assert-package.ps1, A3) check for it, and a packaged launch
// that finds it missing says so and stops instead of limping along.
let firstRunSecrets = null;
try {
  firstRunSecrets = require('./electron-first-run-secrets.cjs');
} catch (e) {
  logErr('[Secrets] first-run secrets module unavailable:', e && e.message);
}

// Set only on the run that generated a new installation; consumed and
// cleared by surfaceFirstRunCredentials so the password is shown once.
let firstRunOwnerPassword = null;
let firstRunStorePath = null;

// Provisions (or reuses) the secret for a packaged installation and returns
// the two settings as spawn environment variables. Returns null when no
// secret could be provisioned: the backend then cannot even import
// app.core.config, so starting it would be a 45-second wait for a port that
// is never going to open.
function packagedSecretEnv(dataDir) {
  if (!firstRunSecrets) return null;
  try {
    const provisioned = firstRunSecrets.provisionSecrets({ dataDir });
    firstRunStorePath = provisioned.storePath;
    if (provisioned.created) {
      // The secret and the password never reach a log file: only the fact
      // that a new installation was provisioned, and where the store is.
      log('[Secrets] provisioned a new installation secret at', provisioned.storePath);
      firstRunOwnerPassword = provisioned.superuserPassword;
    } else {
      log('[Secrets] reusing the stored installation secret at', provisioned.storePath);
    }
    return firstRunSecrets.buildBackendEnv({}, {
      secretKey: provisioned.secretKey,
      superuserPassword: provisioned.superuserPassword,
    });
  } catch (e) {
    logErr('[Secrets] provisioning failed:', e && e.message);
    return null;
  }
}

// A startup failure the owner has to see: the shell would otherwise wait for
// a backend that cannot boot.
function showFatalStartupError(title, message) {
  try {
    dialog.showErrorBox(title, message);
  } catch {}
}

// The owner password is shown exactly once, in a modal dialog on the first
// launch. It is never written to a log file; it stays in the store file for
// later runs and is cleared from memory right after the dialog.
function surfaceFirstRunCredentials() {
  if (!firstRunOwnerPassword) return;
  const password = firstRunOwnerPassword;
  firstRunOwnerPassword = null;
  const options = {
    type: 'info',
    title: 'كلمة مرور المالك (مرة واحدة)',
    message: 'تم إنشاء كلمة مرور المالك لأول مرة. س تظهر مرة واحدة فقط.',
    detail:
      'كلمة المرور: ' + password +
      '\n\nاحفظها الآن، ثم غيّرها من داخل التطبيق بعد أول دخول.' +
      '\nمحفوظة في: ' + (firstRunStorePath || ''),
    buttons: ['حفظت', 'إغلاق'],
    defaultId: 0,
    noLink: true,
  };
  try {
    if (mainWindow) dialog.showMessageBoxSync(mainWindow, options);
    else dialog.showMessageBoxSync(options);
  } catch {
    // The error is deliberately not logged: this path must never put the
    // password into electron.log, and a leaked owner password costs more than
    // a missing dialog does.
  }
}

function startBackend() {
  const { externalDataDir: extDir, dataDir, uploadsDir, invoicesDir, receiptsDir } = ensureExternalDataStructure();
  const backendDir = getBackendPath();
  const dbPath = path.join(dataDir, 'salon_pro.db');
  const dbUrl = `sqlite:///${dbPath.replace(/\\/g, '/')}`;

  let cmd, args, cwd, env;

  if (app.isPackaged) {
    const exeCandidates = backendExeCandidates();
    const exePath = findBackendExe();
    // The packaged backend has no .env to read SECRET_KEY and
    // FIRST_SUPERUSER_PASSWORD from, so they are injected into the spawn
    // environment here. They are spread LAST on purpose: they must win over
    // anything the shell inherited from the desktop environment.
    const secretEnv = packagedSecretEnv(dataDir);
    if (!secretEnv) {
      logErr('[Backend] no SECRET_KEY available; refusing to start the backend');
      showFatalStartupError(
        'تعذّر تشغيل الخادم',
        'لم يتم تجهيز مفتاح التوقيع (SECRET_KEY) المطلوب لتشغيل الخادم، لذلك لم يتم تشغيل التطبيق.' +
        '\n\nراجع سجل الأخطاء في مجلد logs، وتأكد من أن ملف electron-first-run-secrets.cjs مضمّن في حزمة التطبيق.'
      );
      // A packaged build without the module cannot boot the backend and
      // cannot compare update versions either, so there is nothing useful
      // left to run. Stopping here is honest; carrying on would show the
      // owner a window that silently fails every request.
      app.quit();
      return;
    }
    if (exePath) {
      cmd = exePath; args = []; cwd = backendDir;
      env = {
        ...process.env,
        SALON_DATA_DIR: extDir,
        SALON_EXTERNAL_DIR: extDir,
        UPLOADS_DIR: uploadsDir,
        PDF_DIR: invoicesDir,
        RECEIPT_DIR: receiptsDir,
        DATABASE_URL: dbUrl,
        ...secretEnv,
      };
      log('[Backend] Packaged mode:', cmd);
    } else {
      logErr('[Backend] backend.exe NOT FOUND. Searched:', exeCandidates);
      cmd = 'python';
      args = ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'];
      cwd = backendDir;
      env = { ...process.env, SALON_DATA_DIR: extDir, UPLOADS_DIR: uploadsDir, PDF_DIR: invoicesDir, RECEIPT_DIR: receiptsDir, DATABASE_URL: dbUrl, ...secretEnv };
    }
  } else {
    cmd = 'python';
    args = ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000', '--reload'];
    cwd = backendDir;
    env = { ...process.env, SALON_DATA_DIR: extDir, UPLOADS_DIR: uploadsDir, PDF_DIR: invoicesDir, RECEIPT_DIR: receiptsDir, DATABASE_URL: dbUrl };
    log('[Backend] Dev mode:', cmd, args.join(' '));
  }

  log('[Backend] cwd:', cwd);
  log('[Backend] DB:', dbUrl);
  log('[Backend] Uploads:', uploadsDir);

  try {
    backendProcess = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    logErr('spawn threw:', e && e.message);
    return;
  }

  backendProcess.stdout.on('data', (data) => {
    const s = data.toString();
    log(`[Backend] ${s.trim()}`);
    if (s.includes('Uvicorn running on') || s.includes('Application startup complete')) {
      backendReady = true;
      if (mainWindow) try { mainWindow.webContents.send('backend-ready'); } catch {}
    }
  });
  backendProcess.stderr.on('data', (data) => {
    logErr(`[Backend] ${data.toString().trim()}`);
  });
  backendProcess.on('close', (code) => {
    log(`Backend exited code=${code}`);
    backendReady = false;
  });
  backendProcess.on('error', (err) => {
    logErr('Failed to start backend:', err && err.message);
  });
}

function stopBackend() {
  if (backendProcess) {
    try { backendProcess.kill(); } catch {}
    backendProcess = null;
    backendReady = false;
  }
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function isAllowedNavigationUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (
      !app.isPackaged &&
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(parsed.hostname) &&
      parsed.port === '5173'
    ) {
      return true;
    }
    if (parsed.protocol !== 'file:') return false;
    const appRoot = path.resolve(
      app.isPackaged ? path.join(process.resourcesPath, 'app') : __dirname,
    );
    const filePath = path.resolve(
      decodeURIComponent(parsed.pathname).replace(/^\/([A-Za-z]:)/, '$1'),
    );
    return filePath === appRoot || filePath.startsWith(`${appRoot}${path.sep}`);
  } catch {
    return false;
  }
}

function verifyUpdateArtifact(updatesDir, info, zipPath, version) {
  const expectedHash = String(info.sha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedHash)) {
    throw new Error('Update manifest is missing a valid SHA-256 hash');
  }
  const actualHash = crypto
    .createHash('sha256')
    .update(fs.readFileSync(zipPath))
    .digest('hex');
  if (actualHash !== expectedHash) {
    throw new Error('Update artifact hash mismatch');
  }

  const publicKeyPath =
    process.env.SALONPRO_UPDATE_PUBLIC_KEY ||
    path.join(updatesDir, 'update-public-key.pem');
  const bundledPublicKeyPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app', 'update-public-key.pem')
    : null;
  const signature = String(info.signature || '').trim();
  const resolvedPublicKeyPath =
    publicKeyPath && fs.existsSync(publicKeyPath)
      ? publicKeyPath
      : bundledPublicKeyPath && fs.existsSync(bundledPublicKeyPath)
        ? bundledPublicKeyPath
        : null;
  if (!signature || !resolvedPublicKeyPath) {
    throw new Error('Update signature verification is not configured');
  }
  const payload = `${version}:${expectedHash}`;
  const valid = crypto.verify(
    null,
    Buffer.from(payload),
    fs.readFileSync(resolvedPublicKeyPath),
    Buffer.from(signature, 'base64'),
  );
  if (!valid) throw new Error('Update signature verification failed');
}

// ========== نظام التحديث من مجلد خارجي ==========
function checkForUpdates() {
  if (!externalDataDir || !mainWindow) return;
  const updatesDir = path.join(externalDataDir, 'updates');
  const versionFile = path.join(updatesDir, 'version.json');
  if (!fs.existsSync(versionFile)) return;
  try {
    const info = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
    const current = app.getVersion();
    const latest = String(info.version || info.latestVersion || '');
    const notes = info.notes || info.description || '';
    // Compared by parsed numeric components, not as strings: "1.10.0" <= "1.9.0"
    // is TRUE as a string comparison, so a 1.10 release was never offered to a
    // 1.9 installation. A malformed version on either side means "no update".
    if (!firstRunSecrets || !firstRunSecrets.isNewerVersion(latest, current)) return;
    const updateZip = path.join(updatesDir, `update-${latest}.zip`);
    if (!fs.existsSync(updateZip)) return;
    verifyUpdateArtifact(updatesDir, info, updateZip, latest);
    log(`[Updater] new verified version ${latest} (current ${current})`);
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'info', buttons: ['تحديث الآن', 'لاحقاً'], defaultId: 0,
      title: 'تحديث متوفر', message: `إصدار جديد متوفر: ${latest}`,
      detail: notes + '\n\nالملفات في: ' + updatesDir,
    });
    if (choice !== 0) return;
    // applyUpdate is asynchronous: it waits for the backend to exit before it
    // replaces the backend payload.
    void applyUpdate(updatesDir, updateZip, latest);
  } catch (e) { logErr('[Updater] check failed', e && e.message); }
}

// Stops the backend and resolves once the process is really gone.
//
// The wait is the point. Windows keeps a running executable's image mapped,
// and overwriting a mapped file fails with EBUSY. `proc.kill()` returns long
// before the image is released, so copying the new backend.exe over the
// running one raced the exit and failed -- every time -- leaving the machine
// with a new UI and an old backend and an update that could never complete.
function stopBackendAndWait(timeoutMs) {
  const proc = backendProcess;
  if (!proc) return Promise.resolve();
  const limit = timeoutMs || 10000;
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    proc.once('close', done);
    proc.once('error', done);
    try { proc.kill(); } catch { done(); }
    // A backend that refuses to die must not block the update forever.
    setTimeout(done, limit);
  });
}

async function applyUpdate(updatesDir, zipPath, version) {
  const resourcesApp = app.isPackaged ? path.join(process.resourcesPath, 'app') : path.join(__dirname);
  const tempExtract = path.join(updatesDir, `extract-${version}`);
  try {
    if (fs.existsSync(tempExtract)) fs.rmSync(tempExtract, { recursive: true, force: true });
    fs.mkdirSync(tempExtract, { recursive: true });
    const script = "$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath $env:SALONPRO_UPDATE_ZIP -DestinationPath $env:SALONPRO_UPDATE_DEST -Force";
    const encodedScript = Buffer.from(script, 'utf16le').toString('base64');
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedScript], {
      env: { ...process.env, SALONPRO_UPDATE_ZIP: zipPath, SALONPRO_UPDATE_DEST: tempExtract },
      stdio: 'ignore',
    });

    // The archive layout decides where the two payloads land.
    //
    // Current layout (tools/release/build-release.ps1 stages it): the root of
    // the zip holds `app/` and `backend/`, because the backend is a SEPARATE
    // resource in the package (resources/backend) and the update has to
    // replace it too -- an archive without the backend can never update the
    // backend on an installed machine.
    //
    // Legacy layout: the app payload was the whole root of the zip. That is
    // still accepted, because an update archive produced before this change
    // is still on disk somewhere on a salon PC.
    //
    // Copying the whole extracted tree over resources/app would be wrong for
    // the current layout: it would nest the payload one level too deep
    // (resources/app/app/...) and drop the backend inside the app directory
    // instead of replacing resources/backend.
    const extractedApp = path.join(tempExtract, 'app');
    const extractedBackend = path.join(tempExtract, 'backend');

    // The backend is stopped FIRST and the wait is awaited: the running
    // backend.exe is a mapped image, and Windows refuses to overwrite a
    // mapped file. Killing the process is not enough -- the image is only
    // released when the process has actually exited.
    await stopBackendAndWait();
    log('[Updater] backend stopped, applying the update');

    // The BACKEND payload is copied before the app payload on purpose. If the
    // backend copy fails, the old UI is still in place and the installation
    // stays consistent; the other order would leave a new UI against an old
    // backend, which is the state that cannot be repaired by running the
    // update again.
    if (fs.existsSync(extractedApp)) {
      if (fs.existsSync(extractedBackend)) {
        const resourcesBackend = app.isPackaged
          ? path.join(process.resourcesPath, 'backend')
          : path.join(resourcesApp, 'backend');
        copyRecursiveSync(extractedBackend, resourcesBackend);
        log('[Updater] backend payload replaced at', resourcesBackend);
      }
      copyRecursiveSync(extractedApp, resourcesApp);
    } else {
      copyRecursiveSync(tempExtract, resourcesApp);
    }
    fs.rmSync(tempExtract, { recursive: true, force: true });
    fs.renameSync(zipPath, path.join(updatesDir, `installed-${version}.zip`));
  } catch (e) {
    // The extracted payload is hundreds of megabytes. Leaving it behind after
    // a failed update fills the disk on a salon PC and makes the next attempt
    // start from a dirty directory.
    try { if (fs.existsSync(tempExtract)) fs.rmSync(tempExtract, { recursive: true, force: true }); } catch {}
    logErr('[Updater] apply failed', e && e.message);
    dialog.showErrorBox(
      'خطأ التحديث',
      'فشل تطبيق التحديث: ' + (e && e.message ? e.message : e) +
        '\n\nلم يكتمل التثبيت. أعد تشغيل البرنامج، وإن استمر الخطأ فثبّت النسخة الجديدة يدويًا.'
    );
    return;
  }
  dialog.showMessageBoxSync(mainWindow, { type: 'info', title: 'تم التحديث', message: `تم تثبيت ${version}. سيُعاد التشغيل.` });
  app.relaunch(); app.quit();
}

function copyRecursiveSync(src, dest) {
  const sourceRoot = path.resolve(src);
  const destinationRoot = path.resolve(dest);
  const stat = fs.statSync(sourceRoot);
  if (stat.isDirectory()) {
    if (!fs.existsSync(destinationRoot)) fs.mkdirSync(destinationRoot, { recursive: true });
    for (const entry of fs.readdirSync(sourceRoot)) {
      const sourcePath = path.resolve(sourceRoot, entry);
      const destinationPath = path.resolve(destinationRoot, entry);
      const relativeSource = path.relative(sourceRoot, sourcePath);
      const relativeDestination = path.relative(destinationRoot, destinationPath);
      if (
        relativeSource.startsWith('..') ||
        path.isAbsolute(relativeSource) ||
        relativeDestination.startsWith('..') ||
        path.isAbsolute(relativeDestination)
      ) {
        throw new Error('Update path escapes the application directory');
      }
      copyRecursiveSync(sourcePath, destinationPath);
    }
  } else {
    if (destinationRoot.includes('SalonProData')) return;
    fs.copyFileSync(sourceRoot, destinationRoot);
  }
}

async function runDiagnostics(trigger) {
  if (!mainWindow) return null;
  try {
    const state = await mainWindow.webContents.executeJavaScript(`(() => {
      const root = document.getElementById('root');
      const cs = root ? getComputedStyle(root) : null;
      const bodyCs = getComputedStyle(document.body);
      return {
        url: location.href,
        title: document.title,
        rootExists: !!root,
        rootChildren: root ? root.children.length : -1,
        rootText: root ? (root.innerText || '').slice(0, 200) : null,
        rootHTMLLen: root ? root.innerHTML.length : -1,
        bodyBg: bodyCs ? bodyCs.backgroundColor : null,
        scripts: Array.from(document.scripts).map(s => s.src || 'inline').slice(0, 10),
        stylesheets: Array.from(document.styleSheets).map(s => { try { return { href: s.href, rules: s.cssRules.length }; } catch (e) { return { href: s.href, rules: 'blocked' }; } }).slice(0, 10),
      };
    })()`, true);
    log(`[Diag:${trigger}] DOM:`, state);
    try {
      const img = await mainWindow.capturePage();
      const outPath = logFilePath
        ? path.join(path.dirname(logFilePath), `screenshot-${Date.now()}.png`)
        : path.join(app.getPath('temp'), `salonpro-shot-${Date.now()}.png`);
      fs.writeFileSync(outPath, img.toPNG());
      log(`[Diag:${trigger}] screenshot saved:`, outPath);
    } catch (e) { logErr('[Diag] screenshot failed', e && e.message); }
    return state;
  } catch (e) {
    logErr('[Diag] executeJavaScript failed', e && e.message);
    return null;
  }
}

function resolveIndexHtml() {
  const candidates = [
    path.join(__dirname, 'index.html'),
    path.join(__dirname, 'dist', 'index.html'),
    path.join(process.resourcesPath, 'app', 'index.html'),
    path.join(process.resourcesPath, 'app', 'dist', 'index.html'),
  ];
  const found = candidates.find(p => fs.existsSync(p));
  if (found) log('[Electron] Loading:', found);
  else logErr('[Electron] index.html NOT FOUND. Searched:', candidates);
  return found || candidates[0];
}

// Defence in depth for every webContents, not just the main window: a future
// window (or one opened by a bug) inherits the same navigation, popup and
// webview rules instead of starting unrestricted.
app.on('web-contents-created', (_event, contents) => {
  // DevTools and internal views are not windows of the app; restricting their
  // navigation would break the debugger opened in dev mode.
  if (contents.getType() !== 'window') return;
  contents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (isAllowedNavigationUrl(url)) return;
    event.preventDefault();
    logErr('[Electron] blocked navigation:', url);
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

// ========== Content-Security-Policy ==========
// Packaged builds load the renderer from file://, so there are no server
// headers to carry a CSP: inject it on the main-frame response instead.
// Development runs stay untouched unless SALONPRO_CSP=1 is set for
// verification; SALONPRO_DISABLE_CSP=1 is the documented emergency exit.
function setupCsp() {
  if (process.env.SALONPRO_DISABLE_CSP === '1') {
    logErr(`[CSP] DISABLED by SALONPRO_DISABLE_CSP=1 (emergency override, isPackaged: ${app.isPackaged})`);
    return;
  }
  if (!app.isPackaged && process.env.SALONPRO_CSP !== '1') {
    log('[CSP] Not enforced in dev (set SALONPRO_CSP=1 to verify, SALONPRO_DISABLE_CSP=1 to bypass)');
    return;
  }

  const policy = buildCsp({
    apiOrigins: buildApiOrigins(process.env.BACKEND_PORT),
    devOrigins: app.isPackaged ? [] : buildDevOrigins(),
  });

  try {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const responseHeaders = details.responseHeaders || {};
      const hasCsp = Object.keys(responseHeaders).some(
        (name) => name.toLowerCase() === 'content-security-policy',
      );
      if (details.resourceType === 'mainFrame' && !hasCsp) {
        responseHeaders['Content-Security-Policy'] = [policy];
      }
      callback({ responseHeaders });
    });
    log(`[CSP] Enforced on main-frame documents (isPackaged: ${app.isPackaged})`);
  } catch (e) {
    logErr('[CSP] Setup failed:', e && e.message);
  }
}

function createWindow() {
  const preloadPath = path.join(__dirname, 'electron-preload.cjs');
  log('Preload exists:', fs.existsSync(preloadPath), preloadPath);

  // Deny every powerful web permission by default (camera, microphone,
  // geolocation, clipboard-read, ...). The UI only legitimately needs desktop
  // notifications; a compromised renderer must not get the rest silently.
  try {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === 'notifications');
    });
  } catch (e) {
    logErr('[Electron] permission handler setup failed:', e && e.message);
  }

  mainWindow = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 700,
    backgroundColor: '#f8fafc',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: preloadPath,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
    icon: fs.existsSync(path.join(__dirname, 'build', 'icon.png')) ? path.join(__dirname, 'build', 'icon.png') : undefined,
    titleBarStyle: 'default',
    show: false,
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const blockUnexpectedNavigation = (event, url) => {
    if (isAllowedNavigationUrl(url)) return;
    event.preventDefault();
    logErr('[Electron] blocked navigation:', url);
  };
  mainWindow.webContents.on('will-navigate', blockUnexpectedNavigation);
  mainWindow.webContents.on('will-redirect', blockUnexpectedNavigation);
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    logErr(`did-fail-load ${validatedURL}: ${errorDescription} (${errorCode})`);
  });
  mainWindow.webContents.on('console-message', (event, ...args) => {
    // Electron >= 30 passes one details object; older runtimes passed
    // (level, message, line, sourceId). Accept both so the renderer log keeps
    // working whichever Electron the package was built with.
    const details = args[0] && typeof args[0] === 'object' ? args[0] : null;
    const level = details ? details.level : args[0];
    const message = details ? details.message : args[1];
    const line = details ? details.lineNumber : args[2];
    const sourceId = details ? details.sourceId : args[3];
    const isError =
      typeof level === 'number'
        ? level >= 2
        : ['warning', 'error'].includes(String(level));
    writeLog(isError ? 'ERROR' : 'INFO', `[Renderer] ${message} (${sourceId}:${line})`);
  });
  mainWindow.webContents.on('render-process-gone', (event, details) => {
    logErr('render-process-gone:', JSON.stringify(details));
    try {
      dialog.showMessageBoxSync(mainWindow, {
        type: 'error', title: 'تعطل العرض',
        message: 'تعطلت صفحة العرض. سيُعاد تحميلها.',
        detail: `reason=${details.reason}. راجع: ${logFilePath || ''}`,
      });
    } catch {}
    try { mainWindow.webContents.reload(); } catch {}
  });
  mainWindow.webContents.on('unresponsive', () => {
    logErr('window unresponsive');
  });

  const showNow = (why) => {
    try {
      if (mainWindow && !mainWindow.isVisible()) {
        mainWindow.show();
        log('Window shown via', why);
      }
    } catch {}
  };
  mainWindow.once('ready-to-show', () => {
    showNow('ready-to-show');
    setTimeout(() => checkForUpdates(), 2000);
    // تشخيص الشاشة السوداء: حالة الـ DOM + سكرين شوت في logs/
    setTimeout(() => runDiagnostics('auto'), 6000);
  });
  // ضمان: لو ready-to-show لم يُطلق (صفحة معلقة) نظهر النافذة خلال 8 ثوانٍ بدل الشاشة السوداء
  setTimeout(() => showNow('fallback-timeout'), 8000);

  if (app.isPackaged) {
    const indexPath = resolveIndexHtml();
    mainWindow.loadFile(indexPath).catch(err => logErr('loadFile error:', err && err.message));
    if (process.argv.includes('--devtools')) {
      mainWindow.webContents.openDevTools();
    }
  } else {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  setupCsp();
  startBackend();
  // انتظر الباك إند (backend.exe يأخذ ~10-20 ثانية أول مرة) قبل إظهار النافذة،
  // لكن لا تنتظر 45 ثانية كاملة إن ماتت عملية الباك إند أصلًا (spawn فشل):
  // المستخدم يرى لا شيء ويظنه لا يفتح. النافذة تظهر والواجهة تعيد المحاولة.
  const backendWait = waitForBackend(45000);
  const backendDied = backendProcess
    ? new Promise((resolve) => {
        backendProcess.once('close', () => setTimeout(() => resolve(false), 3000));
      })
    : null;
  const ok = backendDied ? await Promise.race([backendWait, backendDied]) : await backendWait;
  if (!ok) logErr('Continuing without confirmed backend — login may retry');
  createWindow();
  // A newly provisioned installation shows its owner password exactly once,
  // here, in the startup path.
  surfaceFirstRunCredentials();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { stopBackend(); if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { stopBackend(); });

ipcMain.handle('get-backend-status', () => backendReady);
ipcMain.handle('get-external-path', () => externalDataDir);
ipcMain.handle('get-app-version', () => app.getVersion());
ipcMain.handle('check-updates', () => { checkForUpdates(); return true; });
ipcMain.handle('run-diagnostics', () => runDiagnostics('manual'));
ipcMain.handle('open-external-data', async () => {
  if (externalDataDir && fs.existsSync(externalDataDir)) await shell.openPath(externalDataDir);
  return externalDataDir;
});

// ========== تخزين التوكنات مشفّرًا (وضع Electron على file://) ==========
// لا تُكتب قيم التوكنات في أي log: الرسائل هنا تصف النتيجة فقط.
const AUTH_SESSION_FILE = 'auth-session.bin';
const MAX_TOKEN_LENGTH = 8192;

function getAuthSessionPath() {
  return path.join(app.getPath('userData'), AUTH_SESSION_FILE);
}

function isTokenValue(value) {
  return value === null || (typeof value === 'string' && value.length <= MAX_TOKEN_LENGTH);
}

function normalizeTokenPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const accessToken = payload.accessToken ?? null;
  const refreshToken = payload.refreshToken ?? null;
  if (!isTokenValue(accessToken) || !isTokenValue(refreshToken)) return null;
  if (!accessToken && !refreshToken) return null;
  return { accessToken, refreshToken };
}

ipcMain.handle('secure-token-get', () => {
  if (!safeStorage.isEncryptionAvailable()) {
    logErr('[SecureToken] OS encryption unavailable; stored session cannot be read');
    return null;
  }
  try {
    const filePath = getAuthSessionPath();
    if (!fs.existsSync(filePath)) return null;
    const decrypted = safeStorage.decryptString(fs.readFileSync(filePath));
    return normalizeTokenPayload(JSON.parse(decrypted));
  } catch (e) {
    logErr('[SecureToken] Failed to read stored session:', e && e.message);
    return null;
  }
});

ipcMain.handle('secure-token-set', (event, payload) => {
  if (!safeStorage.isEncryptionAvailable()) {
    logErr('[SecureToken] OS encryption unavailable; refusing to store session');
    return { ok: false, reason: 'unavailable' };
  }
  const tokens = normalizeTokenPayload(payload);
  if (!tokens) return { ok: false, reason: 'invalid' };
  try {
    const filePath = getAuthSessionPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, safeStorage.encryptString(JSON.stringify(tokens)));
    return { ok: true };
  } catch (e) {
    logErr('[SecureToken] Failed to store session:', e && e.message);
    return { ok: false, reason: 'write-failed' };
  }
});

ipcMain.handle('secure-token-clear', () => {
  try {
    const filePath = getAuthSessionPath();
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return { ok: true };
  } catch (e) {
    logErr('[SecureToken] Failed to clear stored session:', e && e.message);
    return { ok: false };
  }
});
ipcMain.on('open-external', (event, url) => {
  if (!isSafeExternalUrl(url)) return;
  shell.openExternal(url);
});
