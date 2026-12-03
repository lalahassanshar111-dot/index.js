const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const express = require('express');
const QRCode = require('qrcode');
const pino = require('pino');

const app = express();
const PORT = process.env.PORT || 3000;

// Yahan apni Gemini API Key lagayenge (Render ki settings mein)
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({
  model: "gemini-2.5-flash",
  systemInstruction: "You are a helpful, friendly WhatsApp assistant. Always reply in the exact same language and script the user uses (e.g., if they write in Roman Urdu, reply in natural Roman Urdu; if in Hindi, reply in Hindi; if in English, reply in English; if in Urdu script, reply in Urdu). Keep replies concise, natural, and polite."
});

let qrCodeData = null;
let isConnected = false;

// Web page par QR Code dikhane ke liye (UptimeRobot bhi isi link ko ping karega)
app.get('/', async (req, res) => {
  if (isConnected) {
    return res.send('<h1>WhatsApp AI Bot 24/7 Online hai!</h1>');
  }
  if (qrCodeData) {
    const qrImage = await QRCode.toDataURL(qrCodeData);
    return res.send(`
      <div style="text-align:center; font-family:sans-serif; margin-top:50px;">
        <h2>Apne WhatsApp se yeh QR Code Scan Karein</h2>
        <img src="${qrImage}" style="width:300px; height:300px;" />
        <p>Scan karne ke baad page refresh karein.</p>
      </div>
    `);
  }
  res.send('<h1>QR Code ban raha hai... 5 second baad page refresh karein.</h1>');
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

async function connectToWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info');

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['WhatsApp AI Bot', 'Chrome', '1.0.0']
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      qrCodeData = qr;
      isConnected = false;
    }
    if (connection === 'close') {
      isConnected = false;
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        connectToWhatsApp();
      }
    } else if (connection === 'open') {
      isConnected = true;
      qrCodeData = null;
      console.log('WhatsApp Connect Ho Gaya!');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;

    // Group messages ko ignore karne ke liye (sirf personal chats par reply)
    if (msg.key.remoteJid.endsWith('@g.us')) return;

    const text = msg.message.conversation || msg.message.extendedTextMessage?.text;
    if (!text) return;

    try {
      const result = await model.generateContent(text);
      const reply = result.response.text();
      await sock.sendMessage(msg.key.remoteJid, { text: reply });
    } catch (error) {
      console.error('AI Error:', error);
    }
  });
}

connectToWhatsApp();
