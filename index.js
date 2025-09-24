const { Telegraf } = require("telegraf");
const fetch = require("node-fetch");
const express = require("express");
const fs = require("fs");

// === CONFIG ===
const API_TOKEN = process.env.API_TOKEN;
const DOMAIN = process.env.DOMAIN; // es: https://tuo-bot.onrender.com
const LOG_FILE = "bot.log";

// === FUNZIONE DI LOG ===
function logToFile(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  fs.appendFile(LOG_FILE, line, err => {
    if (err) console.error("Errore scrittura log:", err);
  });
  console.log(message);
}

// === CONTROLLO TOKEN ===
if (!API_TOKEN || API_TOKEN === "MYTOKEN") {
  console.error("❌ Nessun token valido. Imposta la variabile d'ambiente API_TOKEN.");
  process.exit(1);
}

if (!DOMAIN) {
  console.error("❌ Variabile d'ambiente DOMAIN non impostata. Es: https://tuo-bot.onrender.com");
  process.exit(1);
}

const bot = new Telegraf(API_TOKEN);

// Middleware globale
bot.use((ctx, next) => {
  if (ctx.from) {
    logToFile(`Messaggio da ${ctx.from.username || ctx.from.id} (${ctx.updateType})`);
  }
  return next();
});

// /start
bot.start(ctx => {
  logToFile(`/start da ${ctx.from.username || ctx.from.id}`);
  return ctx.reply(
    "👋 Ciao!\n\nInviami la tua posizione con la graffetta 📎 per avere informazioni sui defibrillatori nelle vicinanze (entro 2 Km)."
  );
});

// Ricevo la posizione
bot.on("location", async ctx => {
  try {
    const lat = ctx.message.location.latitude;
    const lon = ctx.message.location.longitude;
    logToFile(`Posizione ricevuta da ${ctx.from.username || ctx.from.id}: ${lat}, ${lon}`);

    const distance = 2000;
    const query = `https://overpass-api.de/api/interpreter?data=[out:json][timeout:25];(node["emergency"="defibrillator"](around:${distance},${lat},${lon}););out;>;out skel qt;`;

    const response = await fetch(encodeURI(query));
    const data = await response.json();

    let r = `📍 *Trovati ${data.elements.length} defibrillatori nell'area:*\n\n`;

    const def = [];

    for (let i = 0; i < data.elements.length; i++) {
      const defibrillatori = data.elements[i];
      const distanza = (TrovaDistanza(lat, lon, defibrillatori.lat, defibrillatori.lon) * 1000).toFixed(0);
      const nome = defibrillatori.tags?.name || "Nessun nome";
      const pos = defibrillatori.tags?.["defibrillator:location"]
        ? `(${defibrillatori.tags["defibrillator:location"]})`
        : "";

      const mapsLink = `https://www.google.com/maps/dir/${lat},${lon}/${defibrillatori.lat},${defibrillatori.lon}`;

      const p = {
        text: `*${nome}* ${pos}\n📏 Distanza: ${distanza}m\n[Apri in Google Maps](${mapsLink})\n`,
        dist: parseInt(distanza, 10)
      };
      def.push(p);
    }

    def.sort((a, b) => a.dist - b.dist);

    def.forEach((item, i) => {
      r += `*${i + 1}.* ${item.text}\n`;
    });

    await ctx.replyWithMarkdown(r, { disable_web_page_preview: true });
    logToFile(`Risposta inviata a ${ctx.from.username || ctx.from.id} con ${def.length} risultati`);
  } catch (err) {
    console.error(err);
    await ctx.reply(`❌ Errore: ${err.message || err}`);
    logToFile(`Errore per ${ctx.from.username || ctx.from.id}: ${err.message}`);
  }
});

function TrovaDistanza(latp, lonp, latd, lond) {
  latp = parseFloat(latp);
  lonp = parseFloat(lonp);
  latd = parseFloat(latd);
  lond = parseFloat(lond);
  const theta = lonp - lond;
  let dist =
    Math.sin(latp * (Math.PI / 180)) * Math.sin(latd * (Math.PI / 180)) +
    Math.cos(latp * (Math.PI / 180)) *
      Math.cos(latd * (Math.PI / 180)) *
      Math.cos(theta * (Math.PI / 180));
  dist = Math.acos(Math.max(-1, Math.min(1, dist)));
  dist = dist * (180 / Math.PI);
  const distanza = dist * 60 * 1.1515 * 1.609344;
  return distanza;
}

// === Web server per webhook ===
const app = express();
app.get("/", (req, res) => res.send("🤖 Bot attivo via webhook!"));

// Middleware di Telegraf (aggiornamenti Telegram)
app.use(bot.webhookCallback(`/bot${API_TOKEN}`));

const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
  logToFile(`🌐 Web server listening on port ${PORT}`);

  // Imposta webhook su Telegram
  const webhookUrl = `${DOMAIN}/bot${API_TOKEN}`;
  await bot.telegram.setWebhook(webhookUrl);
  logToFile(`🔗 Webhook impostato su: ${webhookUrl}`);
});

// Graceful shutdown
process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
