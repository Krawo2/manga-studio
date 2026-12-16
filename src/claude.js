// Alles, was die Text-KI erledigt: Charakteranalyse, Seiten-/Panelplanung, Cover-Prompts.
// Zwei Anbieter: Google Gemini (kostenloser Schlüssel, keine Kreditkarte) oder Claude.
// Schlüssel bleiben in diesem Browser (localStorage) und gehen nur an den jeweiligen Anbieter.
// Ohne Schlüssel nutzt die App den Kopierweg über einen beliebigen KI-Chat.
import Anthropic from '@anthropic-ai/sdk';
import { STYLES, COLOR_MODES, SHOTS } from './presets.js';
import { loadSettings, saveSettings } from './store.js';
import { extractJson } from './plan.js';
import { blobToBase64 } from './render.js';
import { castList } from './cast.js';

export const MODEL = 'claude-opus-5-5';

let client;
let clientKey;
function getClient() {
  const key = loadSettings().anthropicKey;
  if (!key) throw new Error('Bitte zuerst unter „Einstellungen“ deinen Claude-API-Schlüssel eintragen.');
  if (!client || clientKey !== key) {
    client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2 });
    clientKey = key;
  }
  return client;
}

// Welche Text-KI läuft automatisch? Gemini hat Vorrang, weil kostenlos.
export function textProvider() {
  const s = loadSettings();
  if (s.geminiKey) return 'gemini';
  if (s.anthropicKey) return 'claude';
  return null;
}
export const isConfigured = () => Boolean(textProvider());
export const providerName = () => ({ gemini: 'Gemini', claude: 'Claude' }[textProvider()] || 'die KI');

// --- Google Gemini ------------------------------------------------------------
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const geminiHeaders = () => ({ 'x-goog-api-key': loadSettings().geminiKey, 'Content-Type': 'application/json' });

// Bestes verfügbares „Flash“-Modell finden, falls das eingestellte nicht (mehr) existiert.
async function pickGeminiModel(exclude) {
  const res = await fetch(`${GEMINI_API}/models?pageSize=200`, { headers: geminiHeaders() });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(geminiError(res.status, json));
  const ver = (n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const names = (json.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/image|tts|audio|live|embedding|exp/.test(n) && n !== exclude);
  names.sort((a, b) => ver(b) - ver(a) || (/lite/.test(a) - /lite/.test(b)) || (/preview/.test(a) - /preview/.test(b)));
  if (!names.length) throw new Error('Gemini: Kein passendes Modell gefunden.');
  return names[0];
}

function geminiError(status, json) {
  const msg = json?.error?.message || `HTTP ${status}`;
  if (status === 429) return 'Gemini: Das kostenlose Tageslimit ist erreicht (oder zu viele Anfragen pro Minute). Warte kurz bzw. bis morgen – es kostet nie etwas. Solange geht es über „Prompt kopieren“ mit einem KI-Chat.';
  if (status === 400 && /api key/i.test(msg)) return 'Gemini: Der Schlüssel ist ungültig. Bitte unter „API-Schlüssel“ prüfen.';
  if (status === 403) return `Gemini: Zugriff verweigert (${msg}). Ist der Schlüssel richtig kopiert?`;
  return `Gemini-Fehler: ${msg}`;
}

const toGeminiParts = (content) => content.map((b) => (b.type === 'image'
  ? { inline_data: { mime_type: b.source.media_type, data: b.source.data } }
  : { text: b.text }));

async function askGemini({ system, content, schema, maxTokens }) {
  const settings = loadSettings();
  let model = settings.geminiModel || 'gemini-2.5-flash';
  const body = (withSchema) => ({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: toGeminiParts(content) }],
    generationConfig: {
      maxOutputTokens: Math.max(maxTokens, 8192),
      ...(schema ? { responseMimeType: 'application/json', ...(withSchema ? { responseJsonSchema: schema } : {}) } : {}),
    },
  });
  let withSchema = Boolean(schema);
  for (let attempt = 0; attempt < 4; attempt++) {
    let res;
    try {
      res = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: geminiHeaders(), body: JSON.stringify(body(withSchema)) });
    } catch {
      throw new Error('Gemini nicht erreichbar. Bist du online?');
    }
    const json = await res.json().catch(() => ({}));
    if (res.status === 404) {
      // Modell gibt es nicht (mehr) → neuestes Flash-Modell suchen und merken
      model = await pickGeminiModel(model);
      const s = loadSettings(); s.geminiModel = model; saveSettings(s);
      continue;
    }
    if (res.status === 400 && withSchema && /schema|responseJsonSchema/i.test(json?.error?.message || '')) {
      withSchema = false; // ältere Modelle: Schema steht ohnehin auch im Prompt
      continue;
    }
    if (res.status === 503 && attempt < 3) { await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); continue; }
    if (!res.ok) throw new Error(geminiError(res.status, json));
    if (json.promptFeedback?.blockReason) throw new Error(`Gemini hat die Anfrage blockiert (${json.promptFeedback.blockReason}). Formuliere die Story etwas anders.`);
    const cand = json.candidates?.[0];
    if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT') throw new Error('Gemini hat die Antwort aus Sicherheitsgründen blockiert. Formuliere die Story etwas anders.');
    if (cand?.finishReason === 'MAX_TOKENS') throw new Error('Antwort wurde abgeschnitten (zu lang). Bitte Kapitel kürzen oder weniger Seiten anfordern.');
    const text = (cand?.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join('');
    if (!text.trim()) throw new Error('Gemini hat eine leere Antwort geliefert – bitte noch einmal versuchen.');
    if (!schema) return text.trim();
    try {
      return extractJson(text);
    } catch {
      throw new Error('Gemini hat kein gültiges JSON geliefert – bitte noch einmal versuchen.');
    }
  }
  throw new Error('Gemini: Kein passendes Modell erreichbar.');
}

// Ein Aufruf mit serverseitigem Fallback bei Ablehnungen (refusal) und optionalem JSON-Schema.
async function ask({ system, content, schema, effort = 'medium', maxTokens = 16000 }) {
  if (textProvider() === 'gemini') {
    // Gemini kennt kein Ausgabe-Schema bei allen Modellen → Schema zusätzlich in den Prompt
    const withSchema = schema ? [...content, { type: 'text', text: `\nAnswer with JSON only, matching this JSON schema:\n${JSON.stringify(schema)}` }] : content;
    return askGemini({ system, content: withSchema, schema, maxTokens });
  }
  // Streaming verhindert HTTP-Timeouts bei langen Planungen; wir brauchen nur das Endergebnis.
  const response = await getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: {
      effort,
      ...(schema ? { format: { type: 'json_schema', schema } } : {}),
    },
    system,
    messages: [{ role: 'user', content }],
  }).finalMessage();

  if (response.stop_reason === 'refusal') {
    throw new Error(`Claude hat die Anfrage abgelehnt: ${response.stop_details?.explanation || 'ohne Begründung'}`);
  }
  if (response.stop_reason === 'max_tokens') {
    throw new Error('Antwort wurde abgeschnitten (zu lang). Bitte Kapitel kürzen oder weniger Seiten anfordern.');
  }
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!schema) return text.trim();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Claude hat kein gültiges JSON geliefert.');
  }
}

function styleContext(project) {
  return [
    `Art style: ${STYLES[project.style]?.prompt}`,
    `Coloring: ${COLOR_MODES[project.colorMode]?.prompt}`,
    `Reading direction: ${project.readingDirection === 'rtl' ? 'right-to-left (Japanese)' : 'left-to-right (Western)'}`,
    project.universe?.name ? `Universe / franchise: ${project.universe.name}${project.universe.notes ? ` – ${project.universe.notes}` : ''}` : '',
  ].filter(Boolean).join('\n');
}

function characterSheet(project) {
  const cast = castList(project);
  if (!cast.length) return '(no characters defined)';
  return cast
    .map((e) => {
      const role = !e.variant && e.character.description && e.character.appearance ? `\n  Personality/role: ${e.character.description}` : '';
      const tag = e.variant ? ` [version of ${e.character.name}: ${e.variant.label}]` : '';
      return `- ${e.key}${tag}: ${e.appearance || '(no description)'}${role}`;
    })
    .join('\n');
}

// --- 1. Charakter aus Beispielbildern beschreiben -------------------------

const CHARACTER_SYSTEM = 'You are a professional manga character designer.';

function characterTask(project, character) {
  return `These are reference images for the manga character "${character.name}".
Notes from the author: ${character.description || '(none)'}

Write a precise visual character design sheet in English that an illustrator or image model can use to draw this character consistently in every panel.
Cover: apparent age, gender presentation, body type and height, face shape, eyes (shape, color), eyebrows, hair (style, length, color, notable strands), skin tone, distinguishing marks, default outfit with colors, accessories, and typical expression/posture.
Translate the look into the manga style "${STYLES[project.style]?.label}". If the references are photos of real people, describe only a stylized manga character inspired by their general look (hair, clothing, colors), not a likeness.
Output a single dense paragraph, max 120 words, no headings.`;
}

export async function analyzeCharacter(project, character, images) {
  const imageBlocks = [];
  for (const blob of images) {
    imageBlocks.push({ type: 'image', source: { type: 'base64', media_type: blob.type || 'image/jpeg', data: await blobToBase64(blob) } });
  }
  const content = [...imageBlocks, { type: 'text', text: characterTask(project, character) }];
  return ask({ system: CHARACTER_SYSTEM, content, effort: 'low', maxTokens: 4000 });
}

// --- 2. Kapitel in Seiten und Panels zerlegen -----------------------------

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['pages'],
  properties: {
    pages: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['panels'],
        properties: {
          panels: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['description', 'shot', 'characters', 'dialogue'],
              properties: {
                description: { type: 'string' },
                shot: { type: 'string', enum: SHOTS },
                characters: { type: 'array', items: { type: 'string' } },
                dialogue: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['speaker', 'text', 'kind'],
                    properties: {
                      speaker: { type: 'string' },
                      text: { type: 'string' },
                      kind: { type: 'string', enum: ['speech', 'thought', 'shout', 'narration', 'sfx'] },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

const PLAN_SYSTEM = 'You are an experienced manga storyboard artist (name artist). You turn prose into manga pages: pacing, panel breakdown, camera angles and lettering.';

function planTask(project, chapter) {
  const pages = chapter.targetPages || 8;
  return `Manga: "${project.title}"
${styleContext(project)}
World / setting notes: ${project.worldNotes || '(none)'}

Characters (use exactly these names; a name like "X (Kind)" is a separate version of X, e.g. as a child – use the version that fits the scene):
${characterSheet(project)}

Chapter ${chapter.number}: "${chapter.title}"
Story written by the author:
"""
${chapter.story}
"""

Break this chapter into about ${pages} manga pages (stay within ±2 pages unless the story clearly needs otherwise).
Rules:
- Each page has 1 to 6 panels. Vary panel counts for pacing: dramatic moments get few large panels or a 1-panel splash page, dialogue scenes get more panels.
- "description": a self-contained ENGLISH image prompt for this panel only: setting, lighting, what each character does, pose, facial expression, camera framing. Mention characters by name and briefly restate their key visual traits (hair, outfit) so the panel can be drawn without other context. Never ask for text, letters, speech bubbles or sound-effect lettering in the image.
- "shot": camera framing.
- "characters": names of characters visible in the panel (from the list above; empty for scenery).
- "dialogue": lettering in ${project.language || 'German'}, short like real manga lines (max ~15 words per bubble, max 3 bubbles per panel). kind=narration for caption boxes (speaker "Erzähler"), sfx for sound effects (speaker "SFX"), thought for inner monologue, shout for yelling.
- If the story is set in a known fictional universe (game, anime, manga, film, book – e.g. Undertale), keep its canon locations, look and character designs faithful, and describe those designs visually in "description".
- Stay faithful to the author's story; you may add small visual beats, reactions and transitions but no new plot events.
- Order panels in reading order.`;
}

export async function planChapter(project, chapter) {
  const result = await ask({ system: PLAN_SYSTEM, content: [{ type: 'text', text: planTask(project, chapter) }], schema: PLAN_SCHEMA, effort: 'high', maxTokens: 32000 });
  return result.pages;
}

// --- 3. Cover, Farbseite, Rückseite, Kapitelbild --------------------------

const COVER_TASKS = {
  front: 'the FRONT COVER of the manga volume: an iconic, eye-catching key visual featuring the main character(s), portrait orientation, leave the top ~25% relatively calm for the title logo',
  colorPage: 'the opening COLOR PAGE / cover page inside the volume (the illustrated title page that opens the book): an atmospheric illustration that sets the mood of the series, portrait orientation, leave space at the bottom for the title',
  back: 'the BACK COVER: a calmer secondary illustration (e.g. side characters, setting, or a quiet moment), portrait orientation, leave the middle third relatively empty for the blurb text',
  chapter: 'a CHAPTER TITLE PAGE: a dramatic illustration that hints at this chapter\'s central conflict without spoiling the ending, portrait orientation, leave space at the top for the chapter title',
};

const COVER_SYSTEM = 'You are an art director for manga volume covers.';

function coverTask(project, kind, chapter, userIdea) {
  const storySummary = chapter
    ? `Chapter ${chapter.number} "${chapter.title}":\n${chapter.story.slice(0, 6000)}`
    : project.chapters.map((c) => `Chapter ${c.number} "${c.title}": ${c.story.slice(0, 1500)}`).join('\n\n') || '(no chapters yet)';
  return `Manga: "${project.title}"
${styleContext(project)}
World notes: ${project.worldNotes || '(none)'}
Characters:
${characterSheet(project)}

Story:
${storySummary}

Author's idea for this image: ${userIdea || '(none, be creative)'}

Write one ENGLISH image-generation prompt (max 150 words) for ${COVER_TASKS[kind]}.
Describe composition, characters (with their key visual traits), pose, background, lighting and mood. Do not include any text, letters, title or logo in the image itself. Output only the prompt.`;
}

export async function coverPrompt(project, kind, chapter, userIdea) {
  return ask({ system: COVER_SYSTEM, content: [{ type: 'text', text: coverTask(project, kind, chapter, userIdea) }], effort: 'low', maxTokens: 4000 });
}

// --- Ohne API-Schlüssel: Prompts zum Kopieren in einen claude.ai-Chat -------
// Die Antwort fügt man anschließend wieder in die App ein.

export function manualCharacterPrompt(project, character) {
  return `${CHARACTER_SYSTEM}

${characterTask(project, character).replace('These are reference images', 'The attached images are reference images')}

Answer directly in the chat with only that paragraph (no artifact, no file, no introduction).`;
}

export function manualPlanPrompt(project, chapter) {
  return `${PLAN_SYSTEM}

${planTask(project, chapter)}

OUTPUT FORMAT – very important:
Answer directly in the chat (no artifact, no file, no explanation) with exactly ONE \`\`\`json code block containing valid JSON in this shape:
{"pages":[{"panels":[{"description":"...","shot":"medium","characters":["Name"],"dialogue":[{"speaker":"Name","text":"...","kind":"speech"}]}]}]}
- "shot" is one of: ${SHOTS.join(', ')}
- "kind" is one of: speech, thought, shout, narration, sfx
- Use straight double quotes for JSON strings; inside texts use other quote marks (e.g. „…“) or escape them.`;
}

export function manualCoverPrompt(project, kind, chapter, userIdea) {
  return `${COVER_SYSTEM}

${coverTask(project, kind, chapter, userIdea)}

Answer directly in the chat with only the prompt text (no artifact, no file, no introduction).`;
}

// --- 4. Versionen eines Charakters (Kind, Erwachsen, andere Geschlechtsversion …)

const VARIANT_SYSTEM = 'You are a professional manga character designer who creates consistent alternate versions of characters.';

function variantTask(project, character, label) {
  return `Base character "${character.name}" in the manga "${project.title}".
${styleContext(project)}
Base design sheet: ${character.appearance || character.description || '(none)'}
Author notes: ${character.description || '(none)'}

Write the visual design sheet in English for this VERSION of the character: "${label}".
(Examples of what versions mean: "Kind" = as a child, "Jugendlich" = as a teenager, "Erwachsen" = as an adult, "Alt" = elderly, "Weibliche Version" / "Männliche Version" = gender-swapped version.)
Keep everything that makes the character recognizable (hair and eye color, signature items, color palette, personality in the pose) unless the version logically changes it; adapt age, proportions, body, face and outfit to the version.
Output a single dense paragraph, max 120 words, no headings.`;
}

export async function describeVariant(project, character, label) {
  return ask({ system: VARIANT_SYSTEM, content: [{ type: 'text', text: variantTask(project, character, label) }], effort: 'low', maxTokens: 4000 });
}

export function manualVariantPrompt(project, character, label) {
  return `${VARIANT_SYSTEM}

${variantTask(project, character, label)}

Answer directly in the chat with only that paragraph (no artifact, no file, no introduction).`;
}

// --- 5. Universum erkennen (z. B. Undertale) ---------------------------------

const UNIVERSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['universe', 'confidence', 'summary', 'notes', 'characters'],
  properties: {
    universe: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low', 'none'] },
    summary: { type: 'string' },
    notes: { type: 'string' },
    characters: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'description', 'appearance'],
        properties: { name: { type: 'string' }, description: { type: 'string' }, appearance: { type: 'string' } },
      },
    },
  },
};

const UNIVERSE_SYSTEM = 'You are an expert on games, anime, manga, comics, films and books, and on how their worlds and characters look.';

function universeTask(project) {
  const stories = project.chapters
    .map((c) => `Chapter ${c.number} "${c.title}":\n${(c.story || '').slice(0, 4000)}`)
    .join('\n\n') || '(no chapters yet)';
  return `Manga project: "${project.title}"
World notes from the author: ${project.worldNotes || '(none)'}
Characters the author created so far: ${project.characters.map((c) => c.name).join(', ') || '(none)'}

Story:
${stories}

Decide whether this story is set in an existing fictional universe (video game, anime, manga, cartoon, film, book series …), for example Undertale, Pokémon or Naruto – judged by names of characters, places, items, terms and events.
Return:
- "universe": the name of the universe, or "" if it is an original world.
- "confidence": high / medium / low, or none for an original world.
- "summary": 1–2 sentences in German for the author explaining what you recognized and why.
- "notes": ENGLISH notes for illustrators (max 120 words): the universe's typical locations, atmosphere, visual style and color palette that panels should stay faithful to. For an original world, summarize the world from the story instead.
- "characters": canon characters of that universe who appear or are mentioned in the story (max 10; empty for an original world). For each: "name" (canon name), "description" (German, one sentence: who they are), "appearance" (ENGLISH visual design sheet, max 80 words: body, face, hair, colors, outfit, signature items).`;
}

export async function detectUniverse(project) {
  return ask({ system: UNIVERSE_SYSTEM, content: [{ type: 'text', text: universeTask(project) }], schema: UNIVERSE_SCHEMA, effort: 'medium', maxTokens: 8000 });
}

export function manualUniversePrompt(project) {
  return `${UNIVERSE_SYSTEM}

${universeTask(project)}

OUTPUT FORMAT: answer directly in the chat (no artifact, no file, no explanation) with exactly ONE \`\`\`json code block:
{"universe":"...","confidence":"high","summary":"...","notes":"...","characters":[{"name":"...","description":"...","appearance":"..."}]}`;
}
