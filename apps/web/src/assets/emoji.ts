export type EmojiEntry = [string, string];
export type EmojiSection = [string, EmojiEntry[]];

export const EMOJI: EmojiSection[] = [
  ['Caras', [
    ['😀', 'sonrisa feliz'], ['😃', 'alegre'], ['😄', 'risa'], ['😁', 'dientes'], ['😆', 'carcajada'], ['😅', 'sudor nervios'], ['🤣', 'revolcarse risa'], ['😂', 'lagrimas risa jaja'],
    ['🙂', 'leve sonrisa'], ['🙃', 'al reves'], ['😉', 'guiño'], ['😊', 'sonrojado'], ['😇', 'angel'], ['🥰', 'enamorado corazones'], ['😍', 'ojos corazon'], ['🤩', 'estrellas'],
    ['😘', 'beso'], ['😋', 'rico delicioso'], ['😛', 'lengua'], ['😜', 'loco lengua'], ['🤪', 'chiflado'], ['🤑', 'dinero'], ['🤗', 'abrazo'], ['🤭', 'tapa boca'],
    ['🤫', 'silencio'], ['🤔', 'pensando'], ['🤐', 'cremallera'], ['🤨', 'ceja sospecha'], ['😐', 'neutral'], ['😑', 'sin expresion'], ['😶', 'sin boca'], ['😏', 'picaro'],
    ['😒', 'aburrido'], ['🙄', 'ojos arriba'], ['😬', 'mueca'], ['😌', 'aliviado'], ['😔', 'pensativo triste'], ['😪', 'sueño'], ['😴', 'dormido'], ['😷', 'mascarilla'],
    ['🤒', 'enfermo'], ['🤢', 'nauseas'], ['🤮', 'vomito'], ['🥵', 'calor'], ['🥶', 'frio'], ['😵', 'mareado'], ['🤯', 'explota cabeza'], ['🤠', 'vaquero'],
    ['🥳', 'fiesta'], ['😎', 'gafas cool'], ['🤓', 'nerd'], ['🧐', 'monoculo'], ['😕', 'confundido'], ['😟', 'preocupado'], ['😮', 'boca abierta'], ['😲', 'asombrado'],
    ['🥺', 'suplica'], ['😢', 'llorar'], ['😭', 'llanto'], ['😱', 'grito miedo'], ['😖', 'frustrado'], ['😤', 'resoplar'], ['😡', 'enojado'], ['🤬', 'maldecir'],
    ['💀', 'calavera muerto'], ['💩', 'caca'], ['🤡', 'payaso'], ['👻', 'fantasma'], ['👽', 'alien'], ['🤖', 'robot'], ['😺', 'gato'], ['🙈', 'mono no ver'],
  ]],
  ['Gente', [
    ['👍', 'pulgar arriba bien si'], ['👎', 'pulgar abajo mal no'], ['👌', 'ok'], ['✌️', 'paz victoria'], ['🤞', 'dedos cruzados'], ['🤟', 'te quiero'], ['🤘', 'rock'], ['🤙', 'llamame'],
    ['👈', 'izquierda'], ['👉', 'derecha'], ['👆', 'arriba'], ['👇', 'abajo'], ['👋', 'hola adios'], ['🤚', 'mano'], ['✋', 'alto'], ['👏', 'aplausos'],
    ['🙌', 'celebrar'], ['🤝', 'acuerdo'], ['🙏', 'por favor gracias'], ['💪', 'fuerza musculo'], ['🫡', 'saludo'], ['🫶', 'corazon manos'], ['👀', 'ojos mirar'], ['🧠', 'cerebro'],
  ]],
  ['Símbolos', [
    ['❤️', 'corazon amor'], ['🧡', 'naranja'], ['💛', 'amarillo'], ['💚', 'verde'], ['💙', 'azul'], ['💜', 'morado'], ['🖤', 'negro'], ['🤍', 'blanco'],
    ['💔', 'roto'], ['💯', 'cien'], ['🔥', 'fuego'], ['✨', 'brillo'], ['⭐', 'estrella'], ['💥', 'explosion'], ['💤', 'zzz'], ['💬', 'mensaje'],
    ['✅', 'hecho check'], ['❌', 'error no'], ['⚠️', 'aviso'], ['❓', 'pregunta'], ['❗', 'exclamacion'], ['🎉', 'fiesta confeti'], ['🎊', 'confeti'], ['🎁', 'regalo'],
  ]],
  ['Actividades', [
    ['🎮', 'videojuego mando'], ['🕹️', 'joystick'], ['🎲', 'dado'], ['♟️', 'ajedrez'], ['🎯', 'diana'], ['🏆', 'trofeo'], ['🥇', 'oro'], ['⚽', 'futbol'],
    ['🏀', 'baloncesto'], ['⚾', 'beisbol'], ['🎵', 'musica'], ['🎧', 'audifonos'], ['🎤', 'microfono'], ['🎬', 'cine'], ['📸', 'foto camara'], ['💻', 'laptop'],
    ['📱', 'movil'], ['🖥️', 'pc'], ['⌨️', 'teclado'], ['🖱️', 'raton'], ['💾', 'disquete'], ['📁', 'carpeta'], ['🔒', 'candado'], ['🔑', 'llave'],
  ]],
  ['Comida', [
    ['🍕', 'pizza'], ['🍔', 'hamburguesa'], ['🍟', 'papas'], ['🌭', 'perro caliente'], ['🌮', 'taco'], ['🍗', 'pollo'], ['🍝', 'pasta'], ['🍣', 'sushi'],
    ['🍩', 'dona'], ['🍪', 'galleta'], ['🎂', 'pastel cumpleaños'], ['🍫', 'chocolate'], ['🍿', 'palomitas'], ['☕', 'cafe'], ['🍺', 'cerveza'], ['🥤', 'refresco'],
    ['🍎', 'manzana'], ['🍌', 'platano'], ['🥑', 'aguacate'], ['🍉', 'sandia'], ['🥭', 'mango'], ['🍍', 'piña'], ['🧃', 'jugo'], ['🍹', 'coctel'],
  ]],
  ['Naturaleza', [
    ['🐶', 'perro'], ['🐱', 'gato'], ['🐭', 'raton'], ['🐰', 'conejo'], ['🦊', 'zorro'], ['🐻', 'oso'], ['🐼', 'panda'], ['🐸', 'rana'],
    ['🐔', 'gallina'], ['🐧', 'pinguino'], ['🦄', 'unicornio'], ['🐍', 'serpiente'], ['🐢', 'tortuga'], ['🦈', 'tiburon'], ['🌵', 'cactus'], ['🌴', 'palmera'],
    ['🌹', 'rosa'], ['🌻', 'girasol'], ['🌈', 'arcoiris'], ['☀️', 'sol'], ['🌙', 'luna'], ['⛈️', 'tormenta'], ['❄️', 'nieve'], ['🌊', 'ola mar playa'],
  ]],
];

export const QUICK_REACTIONS = ['👍', '❤️', '😂'];

export const ALL_EMOJI: EmojiEntry[] = EMOJI.flatMap(([, list]) => list);

const emojiChars = new Set(ALL_EMOJI.map(([e]) => e));

export function isOnlyEmoji(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const segments = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed.replace(/\s+/g, ''))].map((s) => s.segment);
  if (segments.length > 27) return false;
  return segments.every((s) => emojiChars.has(s) || /\p{Extended_Pictographic}/u.test(s));
}
