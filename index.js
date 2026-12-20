import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason
} from '@whiskeysockets/baileys';

import { GoogleGenerativeAI } from '@google/generative-ai';
import pino from 'pino';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';

import { SYSTEM_PROMPT } from './prompt.js';

// Load .env without requiring an additional dotenv dependency.
function loadEnvFile() {
  if (!fs.existsSync('.env')) return;

  const content = fs.readFileSync('.env', 'utf8');
  for (const line of content.split(/\\r?\\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const separator = trimmed.indexOf('=');
    if (separator < 1) continue;

    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    value = value.replace(/^["']|["']$/g, '');

    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY belum diisi. Salin .env.example menjadi .env lalu isi API key.');
  process.exit(1);
}

const AUTH_FOLDER = './auth_info';
const TEMP_FOLDER = path.join(os.tmpdir(), 'bot-mia');
const MAX_HISTORY = 40;
const VN_PROBABILITY = 0.35;

fs.mkdirSync(TEMP_FOLDER, { recursive: true });

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
const model = genAI.getGenerativeModel({
  model: process.env.GEMINI_MODEL || 'gemini-1.5-flash',
  systemInstruction: SYSTEM_PROMPT
});

const historyMap = new Map();
const processing = new Set();
const logger = pino({ level: 'silent' });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function cleanResponse(value) {
  return String(value || '')
    .replace(/^```(?:[a-z]+)?\\s*/i, '')
    .replace(/\\s*```$/i, '')
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();
}

function removeEmoji(value) {
  return value
    .replace(/[\\p{Extended_Pictographic}\\p{Emoji_Component}]/gu, '')
    .trim();
}

function shouldUseVN(value) {
  const words = value.trim().split(/\\s+/u).filter(Boolean).length;
  return words >= 4 && words <= 30 && Math.random() < VN_PROBABILITY;
}

function runProcess(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true
    });

    let stderr = '';
    child.stderr.on('data', chunk => {
      stderr += chunk.toString();
    });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`${command} gagal (${code}): ${stderr.slice(-1500)}`));
    });
  });
}

async function generateVN(text) {
  const id = `${Date.now()}-${randomInt(100000, 999999)}`;
  const mp3Path = path.join(TEMP_FOLDER, `${id}.mp3`);
  const oggPath = path.join(TEMP_FOLDER, `${id}.ogg`);
  const ttsText = removeEmoji(text);

  if (!ttsText) throw new Error('Teks TTS kosong');

  try {
    await runProcess('python', [
      '-m', 'edge_tts',
      '--text', ttsText,
      '--voice', 'id-ID-GadisNeural',
      '--rate=+15%',
      '--pitch=+15Hz',
      '--write-media', mp3Path
    ]);

    await runProcess('ffmpeg', [
      '-y', '-i', mp3Path,
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-vbr', 'on',
      '-ar', '48000',
      '-ac', '1',
      oggPath
    ]);

    return fs.readFileSync(oggPath);
  } finally {
    for (const file of [mp3Path, oggPath]) {
      try { fs.unlinkSync(file); } catch {}
    }
  }
}

async function getGeminiResponse(jid, userText) {
  const history = historyMap.get(jid) || [];
  const chat = model.startChat({ history });
  const result = await chat.sendMessage(userText);
  const reply = cleanResponse(result.response.text());

  if (!reply) throw new Error('Gemini menghasilkan respons kosong');

  history.push(
    { role: 'user', parts: [{ text: userText }] },
    { role: 'model', parts: [{ text: reply }] }
  );

  historyMap.set(jid, history.slice(-MAX_HISTORY));
  return reply;
}

async function handleMessage(sock, message) {
  const jid = message.key?.remoteJid;

  // Only one-to-one WhatsApp chats; skip groups, status and broadcasts.
  if (!jid || !jid.endsWith('@s.whatsapp.net')) return;
  if (message.key.fromMe || processing.has(jid)) return;

  const content = message.message;
  if (!content) return;

  const userText =
    content.conversation ||
    content.extendedTextMessage?.text ||
    '';

  if (!userText.trim()) return;

  console.log(`[IN] ${jid}: ${userText}`);
  processing.add(jid);

  try {
    await sock.sendPresenceUpdate('composing', jid);
    await sleep(randomInt(800, 2501));

    const reply = await getGeminiResponse(jid, userText.trim());
    console.log(`[OUT] ${jid}: ${reply}`);

    if (shouldUseVN(reply)) {
      try {
        const audio = await generateVN(reply);
        await sock.sendMessage(jid, {
          audio,
          mimetype: 'audio/ogg; codecs=opus',
          ptt: true
        });
      } catch (error) {
        console.error('[VN ERROR]', error.message);
        await sock.sendMessage(jid, { text: reply });
      }
    } else {
      await sock.sendMessage(jid, { text: reply });
    }
  } catch (error) {
    console.error('[MESSAGE ERROR]', error);
    try {
      await sock.sendMessage(jid, {
        text: 'eh bentar, lagi error njir 😭'
      });
    } catch {}
  } finally {
    try {
      await sock.sendPresenceUpdate('paused', jid);
    } catch {}
    processing.delete(jid);
  }
}

let reconnecting = false;

async function startBot() {
  console.log('Starting BOT MIA...');

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
  const sock = makeWASocket({
    auth: state,
    logger,
    printQRInTerminal: true,
    browser: ['Mia Bot', 'Chrome', '1.0.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const message of messages) {
      handleMessage(sock, message).catch(error => {
        console.error('[HANDLER ERROR]', error);
      });
    }
  });

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      reconnecting = false;
      console.log('BOT MIA CONNECTED!');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      console.log('Connection closed:', statusCode ?? 'unknown');

      if (shouldReconnect && !reconnecting) {
        reconnecting = true;
        await sleep(3000);
        reconnecting = false;
        startBot().catch(error => {
          console.error('[RECONNECT ERROR]', error);
        });
      } else if (!shouldReconnect) {
        console.error('Sesi logout. Hapus auth_info lalu jalankan ulang untuk login kembali.');
      }
    }
  });

  return sock;
}

startBot().catch(error => {
  console.error('[FATAL ERROR]', error);
  process.exit(1);
});
