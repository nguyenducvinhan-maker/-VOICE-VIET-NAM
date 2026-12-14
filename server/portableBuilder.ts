import fs from 'node:fs';
import path from 'node:path';
import { buildExtensionBundle } from './extensionFiles';
import { createZipArchive, type ZipEntryInput } from './zipBuilder';

export const DEFAULT_CLOUD_APP_URL =
  'https://ais-pre-ptmnwaegaqawhi2mtnewvb-1020448857522.asia-southeast1.run.app';

export interface PortableBuildOptions {
  distDir: string;
  cloudAppUrl?: string;
}

function collectFilesRecursive(
  rootDir: string,
  currentDir: string = rootDir
): Array<{ relativePath: string; fullPath: string }> {
  if (!fs.existsSync(currentDir)) return [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const results: Array<{ relativePath: string; fullPath: string }> = [];

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    const relativePath = path.relative(rootDir, fullPath).replace(/\\/g, '/');

    // Exclude internal chat upload preview images from portable distribution
    if (relativePath === 'assets/aistudio' || relativePath.startsWith('assets/aistudio/')) {
      continue;
    }

    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(rootDir, fullPath));
    } else if (entry.isFile()) {
      results.push({ relativePath, fullPath });
    }
  }

  return results;
}

export function buildPortableScripts(cloudAppUrl: string): {
  configEnv: string;
  windowsBat: string;
  powershellServer: string;
  nodeServerMjs: string;
  macosCommand: string;
  linuxSh: string;
  readmeTxt: string;
} {
  const cleanCloudUrl = (cloudAppUrl || DEFAULT_CLOUD_APP_URL).replace(/\/+$/, '');

  const configEnv = `# Cấu hình @Voice VN Portable
# Bạn có thể đổi cổng mạng cục bộ nếu cổng mặc định đang bận
PORTABLE_PORT=43210

# Máy chủ đám mây dự phòng cho tính năng AI Gemini TTS, OCR PDF quét và Trích xuất URL
CLOUD_APP_URL=${cleanCloudUrl}

# (Tùy chọn) Nhập GEMINI_API_KEY của bạn để gọi trực tiếp Google Gemini không qua máy chủ trung gian
GEMINI_API_KEY=
`;

  const powershellServer = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
} catch {}

$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$RootDir = (Split-Path -Parent $ScriptDir).TrimEnd('\\', '/')

$AppDir = Join-Path $RootDir 'app'
$DataDir = Join-Path $RootDir 'data'
$ProfileDir = Join-Path $DataDir 'browser-profile'
$ExtDir = Join-Path $RootDir 'extension'
$ConfigPath = Join-Path $RootDir 'config.env'

if (-not (Test-Path -LiteralPath $DataDir)) { New-Item -ItemType Directory -Path $DataDir -Force | Out-Null }
if (-not (Test-Path -LiteralPath $ProfileDir)) { New-Item -ItemType Directory -Path $ProfileDir -Force | Out-Null }

$Port = 43210
$CloudUrl = '${cleanCloudUrl}'
$GeminiKey = ''

if (Test-Path -LiteralPath $ConfigPath) {
  Get-Content -LiteralPath $ConfigPath -Encoding UTF8 | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
      $parts = $line.Split('=', 2)
      $k = $parts[0].Trim()
      $v = $parts[1].Trim()
      if ($k -eq 'PORTABLE_PORT' -and $v -match '^\\d+$') { $Port = [int]$v }
      elseif ($k -eq 'CLOUD_APP_URL' -and $v) { $CloudUrl = $v.TrimEnd('/') }
      elseif ($k -eq 'GEMINI_API_KEY' -and $v) { $GeminiKey = $v }
    }
  }
}

function Find-FreePort([int]$StartPort) {
  for ($p = $StartPort; $p -lt ($StartPort + 50); $p++) {
    try {
      $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
      $listener.Start()
      $listener.Stop()
      return $p
    } catch {}
  }
  return 0
}

$Port = Find-FreePort $Port
if ($Port -eq 0) {
  Write-Host 'Khong tim thay cong localhost kha dung.' -ForegroundColor Red
  exit 1
}

$Prefix = "http://127.0.0.1:$Port/"
$Http = New-Object System.Net.HttpListener
$Http.Prefixes.Add($Prefix)
$Http.Start()

$MimeTypes = @{
  '.html'        = 'text/html; charset=utf-8'
  '.js'          = 'application/javascript; charset=utf-8'
  '.mjs'         = 'application/javascript; charset=utf-8'
  '.css'         = 'text/css; charset=utf-8'
  '.json'        = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.svg'         = 'image/svg+xml'
  '.png'         = 'image/png'
  '.ico'         = 'image/x-icon'
  '.wasm'        = 'application/wasm'
  '.woff'        = 'font/woff'
  '.woff2'       = 'font/woff2'
  '.txt'         = 'text/plain; charset=utf-8'
}

function Send-Json($Res, [int]$StatusCode, [string]$JsonBody) {
  $Res.StatusCode = $StatusCode
  $Res.Headers.Add('Access-Control-Allow-Origin', '*')
  $Res.ContentType = 'application/json; charset=utf-8'
  $Bytes = [System.Text.Encoding]::UTF8.GetBytes($JsonBody)
  $Res.ContentLength64 = $Bytes.Length
  $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
  $Res.OutputStream.Close()
}

function Find-BrowserExe {
  $candidates = @(
    "$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe",
    "\${env:ProgramFiles(x86)}\\Google\\Chrome\\Application\\chrome.exe",
    "$env:LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe",
    "\${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\msedge.exe",
    "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe"
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c)) { return $c }
  }
  return $null
}

$BrowserExe = Find-BrowserExe
if ($BrowserExe) {
  $BrowserArgStr = "--app=$Prefix --user-data-dir=\`"$ProfileDir\`" --no-first-run --no-default-browser-check"
  if (Test-Path -LiteralPath $ExtDir) {
    $BrowserArgStr += " --load-extension=\`"$ExtDir\`""
  }
  try {
    Start-Process -FilePath $BrowserExe -ArgumentList $BrowserArgStr | Out-Null
  } catch {
    Start-Process $Prefix | Out-Null
  }
} else {
  Start-Process $Prefix | Out-Null
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host "  @Voice VN Portable dang chay tai: $Prefix" -ForegroundColor Green
Write-Host '  Thu vien sach PDF & Giong doc duoc luu trong thu muc data/'
Write-Host '  Giu cua so nay mo khi su dung. Dong cua so hoac nhan Ctrl+C de thoat.'
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

try {
  while ($Http.IsListening) {
    $Ctx = $Http.GetContext()
    $Req = $Ctx.Request
    $Res = $Ctx.Response
    try {
      $RawPath = $Req.Url.AbsolutePath
      if ($RawPath -eq '/api/health') {
        Send-Json $Res 200 ('{"ok":true,"portable":true,"runtime":"powershell","cloudUrl":"' + $CloudUrl + '"}')
        continue
      }

      if ($RawPath.StartsWith('/api/')) {
        if ($Req.HttpMethod -eq 'POST' -and $CloudUrl) {
          $Reader = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
          $BodyText = $Reader.ReadToEnd()
          $Reader.Close()
          try {
            $WebClient = New-Object System.Net.WebClient
            $WebClient.Encoding = [System.Text.Encoding]::UTF8
            $WebClient.Headers.Add('Content-Type', 'application/json')
            $UpstreamBytes = $WebClient.UploadData("$CloudUrl$RawPath", 'POST', [System.Text.Encoding]::UTF8.GetBytes($BodyText))
            $Res.StatusCode = 200
            $Res.ContentType = 'application/json; charset=utf-8'
            $Res.ContentLength64 = $UpstreamBytes.Length
            $Res.OutputStream.Write($UpstreamBytes, 0, $UpstreamBytes.Length)
            $Res.OutputStream.Close()
            continue
          } catch {
            Send-Json $Res 503 '{"error":"May dang ngoai tuyen hoac khong ket noi duoc may chu AI. Hay dung giong Clone Offline hoac Trinh duyet (vi-VN)."}'
            continue
          }
        }
        Send-Json $Res 404 '{"error":"API khong kha dung o che do ngoai tuyen."}'
        continue
      }

      $RelPath = $RawPath.TrimStart('/').Replace('/', '\\')
      if (-not $RelPath) { $RelPath = 'index.html' }
      $FullFile = [System.IO.Path]::GetFullPath((Join-Path $AppDir $RelPath))
      $AppRootFull = [System.IO.Path]::GetFullPath($AppDir)

      if (-not $FullFile.StartsWith($AppRootFull, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $FullFile -PathType Leaf)) {
        $FullFile = Join-Path $AppDir 'index.html'
      }

      $Ext = [System.IO.Path]::GetExtension($FullFile).ToLowerInvariant()
      $Res.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { 'application/octet-stream' }
      $Bytes = [System.IO.File]::ReadAllBytes($FullFile)
      $Res.StatusCode = 200
      $Res.ContentLength64 = $Bytes.Length
      $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
      $Res.OutputStream.Close()
    } catch {
      try { $Res.Abort() } catch {}
    }
  }
} finally {
  $Http.Stop()
  $Http.Close()
}
`;

  const nodeServerMjs = `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT_DIR, 'app');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const PROFILE_DIR = path.join(DATA_DIR, 'browser-profile');
const EXT_DIR = path.join(ROOT_DIR, 'extension');
const CONFIG_PATH = path.join(ROOT_DIR, 'config.env');

fs.mkdirSync(PROFILE_DIR, { recursive: true });

function loadConfigEnv() {
  const cfg = {
    PORTABLE_PORT: '43210',
    CLOUD_APP_URL: ${JSON.stringify(cleanCloudUrl)},
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  };
  if (fs.existsSync(CONFIG_PATH)) {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    for (const line of raw.split(/\\r?\\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
      const idx = trimmed.indexOf('=');
      const k = trimmed.slice(0, idx).trim();
      const v = trimmed.slice(idx + 1).trim();
      if (v) cfg[k] = v;
    }
  }
  return cfg;
}

const config = loadConfigEnv();
const CLOUD_URL = (config.CLOUD_APP_URL || ${JSON.stringify(cleanCloudUrl)}).replace(/\\/+$/, '');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function findFreePort(startPort) {
  return new Promise((resolve) => {
    const tryPort = (port) => {
      const srv = net.createServer();
      srv.once('error', () => tryPort(port + 1));
      srv.once('listening', () => {
        srv.close(() => resolve(port));
      });
      srv.listen(port, '127.0.0.1');
    };
    tryPort(startPort);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 50 * 1024 * 1024) {
        reject(new Error('Tệp tải lên vượt quá 50MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function decodeEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

async function extractUrlLocal(rawUrl) {
  const parsed = new URL(rawUrl.trim());
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Chỉ hỗ trợ URL HTTP/HTTPS.');
  }
  const resp = await fetch(parsed.toString(), {
    headers: { 'User-Agent': 'Mozilla/5.0 VoiceVN-Portable/1.0' },
  });
  if (!resp.ok) throw new Error('Không tải được trang web (HTTP ' + resp.status + ').');
  const html = await resp.text();
  const titleMatch = html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim()) : parsed.hostname;
  const cleaned = html
    .replace(/<script[\\s\\S]*?<\\/script>/gi, ' ')
    .replace(/<style[\\s\\S]*?<\\/style>/gi, ' ')
    .replace(/<nav[\\s\\S]*?<\\/nav>/gi, ' ')
    .replace(/<footer[\\s\\S]*?<\\/footer>/gi, ' ');
  const paras = [...cleaned.matchAll(/<p[^>]*>([\\s\\S]*?)<\\/p>/gi)]
    .map((m) => decodeEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim()))
    .filter((t) => t.length >= 25);
  const content = paras.join('\\n\\n');
  if (!content) throw new Error('Không trích xuất được nội dung văn bản từ trang này.');
  return { title, source: parsed.hostname.replace(/^www\\./, ''), content };
}

function launchPortableBrowser(url) {
  const platform = process.platform;
  const args = [
    '--app=' + url,
    '--user-data-dir=' + PROFILE_DIR,
    '--no-first-run',
    '--no-default-browser-check',
  ];
  if (fs.existsSync(EXT_DIR)) {
    args.push('--load-extension=' + EXT_DIR);
  }

  const candidates =
    platform === 'win32'
      ? [
          path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
          path.join(process.env['ProgramFiles(x86)'] || '', 'Google/Chrome/Application/chrome.exe'),
          path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
          path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
          path.join(process.env.ProgramFiles || '', 'Microsoft/Edge/Application/msedge.exe'),
        ]
      : platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          ]
        : ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];

  for (const exe of candidates) {
    if (!exe) continue;
    if (platform === 'linux' || fs.existsSync(exe)) {
      try {
        const child = execFile(exe, args, { detached: true, stdio: 'ignore' });
        child.unref();
        return;
      } catch {}
    }
  }

  if (platform === 'win32') {
    execFile('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (platform === 'darwin') {
    execFile('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    execFile('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function start() {
  const startPort = Number(config.PORTABLE_PORT) || 43210;
  const port = await findFreePort(startPort);

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1:' + port);
    const pathname = reqUrl.pathname;

    if (pathname === '/api/health') {
      sendJson(res, 200, { ok: true, portable: true, runtime: 'node', cloudUrl: CLOUD_URL });
      return;
    }

    if (pathname === '/api/extract-url' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const extracted = await extractUrlLocal(body.url || '');
        sendJson(res, 200, extracted);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Lỗi trích xuất URL.' });
      }
      return;
    }

    if (pathname === '/api/ocr' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (config.GEMINI_API_KEY) {
          const gemRes = await fetch(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key=' +
              encodeURIComponent(config.GEMINI_API_KEY),
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  {
                    parts: [
                      { inlineData: { mimeType: body.mimeType || 'image/png', data: body.data || '' } },
                      { text: body.prompt || 'Trích xuất toàn bộ văn bản tiếng Việt từ tài liệu này.' },
                    ],
                  },
                ],
              }),
            }
          );
          const gemData = await gemRes.json();
          const text = gemData?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (gemRes.ok && text) {
            sendJson(res, 200, { text });
            return;
          }
          sendJson(res, 502, { error: gemData?.error?.message || 'Lỗi OCR từ Gemini API.' });
          return;
        }

        const proxyRes = await fetch(CLOUD_URL + '/api/ocr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const textBody = await proxyRes.text();
        res.writeHead(proxyRes.status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(textBody);
      } catch {
        sendJson(res, 503, {
          error: 'Không kết nối được máy chủ OCR. Hãy nhập GEMINI_API_KEY vào config.env hoặc kiểm tra kết nối mạng.',
        });
      }
      return;
    }

    if (pathname === '/api/tts' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const proxyRes = await fetch(CLOUD_URL + '/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const textBody = await proxyRes.text();
        res.writeHead(proxyRes.status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(textBody);
      } catch {
        sendJson(res, 503, {
          error: 'Đang chạy ngoại tuyến. Hãy chọn động cơ "Clone Offline" hoặc "Trình duyệt" để đọc không cần Internet.',
        });
      }
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Endpoint không khả dụng ở bản Portable.' });
      return;
    }

    const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\\/+/, '');
    let filePath = path.resolve(APP_DIR, safeRel);
    if (!filePath.startsWith(APP_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(APP_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  server.listen(port, '127.0.0.1', () => {
    const appUrl = 'http://127.0.0.1:' + port + '/';
    console.log('');
    console.log('============================================================');
    console.log('  @Voice VN Portable đang chạy tại: ' + appUrl);
    console.log('  Dữ liệu sách PDF & giọng đọc lưu tại thư mục: data/');
    console.log('  Giữ cửa sổ này mở khi dùng. Nhấn Ctrl+C để tắt.');
    console.log('============================================================');
    launchPortableBrowser(appUrl);
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;

  const windowsBat = `@echo off
chcp 65001 >nul
title @Voice VN Portable
setlocal
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

where node >nul 2>&1
if %ERRORLEVEL%==0 (
  echo Dang khoi dong @Voice VN Portable...
  node "%ROOT_DIR%\\server\\portable-server.mjs"
  goto :end
)

echo Dang khoi dong @Voice VN Portable ^(che do Windows khong can Node.js^)...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\\server\\portable-server.ps1"

:end
if %ERRORLEVEL% neq 0 (
  echo.
  echo Co loi khi khoi dong. Nhan phim bat ky de dong...
  pause >nul
)
`;

  const macosCommand = `#!/bin/bash
cd "$(dirname "$0")"
if command -v node >/dev/null 2>&1; then
  node ./server/portable-server.mjs
else
  PORT=43210
  mkdir -p ./data/browser-profile
  (sleep 1 && open "http://127.0.0.1:$PORT/") &
  echo "@Voice VN Portable dang chay tai http://127.0.0.1:$PORT/"
  echo "Dong cua so Terminal nay de tat ung dung."
  python3 -m http.server "$PORT" --bind 127.0.0.1 --directory ./app
fi
`;

  const linuxSh = `#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if command -v node >/dev/null 2>&1; then
  node ./server/portable-server.mjs
else
  PORT=43210
  mkdir -p ./data/browser-profile
  (sleep 1 && (xdg-open "http://127.0.0.1:$PORT/" >/dev/null 2>&1 || true)) &
  echo "@Voice VN Portable dang chay tai http://127.0.0.1:$PORT/"
  python3 -m http.server "$PORT" --bind 127.0.0.1 --directory ./app
fi
`;

  const readmeTxt = `@Voice VN — BẢN PORTABLE DI ĐỘNG CHO MÁY TÍNH PC
==================================================
Trang chủ cập nhật: ${cleanCloudUrl}

1. CÁCH CHẠY TRỰC TIẾP TRÊN MÁY PC KHÁC (KHÔNG CẦN CÀI ĐẶT):
   - Giải nén toàn bộ tệp VoiceVN-Portable.zip vào một thư mục (hoặc USB).
   - Trên Windows 10/11: Nhấp đúp chuột vào tệp "Chay-VoiceVN-Windows.bat".
     (Tự động mở bằng Microsoft Edge hoặc Google Chrome ở chế độ cửa sổ ứng dụng độc lập,
      KHÔNG cần cài đặt Node.js hay bất kỳ phần mềm phụ trợ nào.)
   - Trên macOS: Nhấp đúp "Chay-VoiceVN-MacOS.command".
   - Trên Linux: Chạy lệnh "./Chay-VoiceVN-Linux.sh".

2. MANG THEO TOÀN BỘ SÁCH PDF & GIỌNG ĐỌC SANG MÁY KHÁC:
   - Toàn bộ sách PDF đã lưu vào Thư viện, lịch sử câu đang đọc dở, từ điển phát âm
     và gói giọng Clone Offline đã tải về đều được lưu nằm gọn trong thư mục "data/browser-profile".
   - Khi chuyển sang máy tính mới, chỉ cần copy nguyên thư mục "VoiceVN-Portable" là dùng tiếp ngay!

   3. CÀI ĐẶT EXTENSION TRÌNH DUYỆT (NẾU MUỐN DÙNG TRÊN TRÌNH DUYỆT CHÍNH):
   - Bộ mã nguồn Extension v1.8.0 đã đóng gói sẵn trong thư mục "extension/".
   - Mở chrome://extensions hoặc edge://extensions -> Bật "Developer mode" -> "Load unpacked" -> Chọn thư mục "extension/".

4. SỬ DỤNG TRÊN ĐIỆN THOẠI (CHẾ ĐỘ ONLINE TỰ ĐỘNG):
   - Mở đường link Web App trên trình duyệt điện thoại (Safari / Chrome):
     ${cleanCloudUrl}/?mode=online
   - Tự động bật giọng AI Gemini Online khi có mạng và chuyển dự phòng mượt khi ngoại tuyến.

5. TÙY CHỈNH NÂNG CAO (config.env):
   - Mặc định kết nối tới ${cleanCloudUrl} khi máy có mạng để dùng AI Gemini TTS / OCR PDF scan.
   - Bạn cũng có thể điền GEMINI_API_KEY của riêng mình vào tệp "config.env".
   - Khi mất mạng hoàn toàn: hãy chọn động cơ "Clone Offline" hoặc "Trình duyệt (vi-VN)".
`;

  return {
    configEnv,
    windowsBat: windowsBat.replace(/\r?\n/g, '\r\n'),
    powershellServer: powershellServer.replace(/\r?\n/g, '\r\n'),
    nodeServerMjs,
    macosCommand,
    linuxSh,
    readmeTxt: readmeTxt.replace(/\r?\n/g, '\r\n'),
  };
}

export async function buildPortableZip(options: PortableBuildOptions): Promise<{
  zipBytes: Uint8Array;
  fileCount: number;
}> {
  const cloudAppUrl = (options.cloudAppUrl || DEFAULT_CLOUD_APP_URL).replace(/\/+$/, '');
  const distFiles = collectFilesRecursive(options.distDir);

  if (!distFiles.some((f) => f.relativePath === 'index.html')) {
    throw new Error('Không tìm thấy tệp ứng dụng đã biên dịch (dist/index.html).');
  }

  const scripts = buildPortableScripts(cloudAppUrl);
  const extensionBundle = buildExtensionBundle(cloudAppUrl);

  const entries: ZipEntryInput[] = [
    { name: 'VoiceVN-Portable/Chay-VoiceVN-Windows.bat', data: scripts.windowsBat },
    { name: 'VoiceVN-Portable/Chay-VoiceVN-MacOS.command', data: scripts.macosCommand },
    { name: 'VoiceVN-Portable/Chay-VoiceVN-Linux.sh', data: scripts.linuxSh },
    { name: 'VoiceVN-Portable/Huong-Dan-Su-Dung.txt', data: scripts.readmeTxt },
    { name: 'VoiceVN-Portable/config.env', data: scripts.configEnv },
    { name: 'VoiceVN-Portable/server/portable-server.ps1', data: scripts.powershellServer },
    { name: 'VoiceVN-Portable/server/portable-server.mjs', data: scripts.nodeServerMjs },
    { name: 'VoiceVN-Portable/data/.keep', data: 'Thư mục lưu dữ liệu sách PDF và giọng đọc di động.\n' },
  ];

  for (const file of distFiles) {
    entries.push({
      name: `VoiceVN-Portable/app/${file.relativePath}`,
      data: fs.readFileSync(file.fullPath),
    });
  }

  for (const extEntry of extensionBundle.entries) {
    entries.push({
      name: `VoiceVN-Portable/extension/${extEntry.name}`,
      data: extEntry.data,
    });
  }

  const zipBytes = await createZipArchive(entries);
  return { zipBytes, fileCount: entries.length };
}
