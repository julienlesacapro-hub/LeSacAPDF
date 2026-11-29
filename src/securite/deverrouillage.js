/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { pdfLib } from "../core/outils.js";
import { S } from "../core/etat.js";
import { Crypt } from "./chiffrement.js";

/* =====================================================================
   VERSION 4.6 — ouverture des PDF protégés par mot de passe.
   Gestionnaire de sécurité standard (ISO 32000-2, 7.6.4) : RC4 40 à 128 bits
   (révisions 2 à 4), AES-128 (révision 4), AES-256 (révisions 5 et 6).
   Le mot de passe est vérifié puis le document est déchiffré en mémoire,
   sur l'appareil, pour être modifié comme un PDF ordinaire.
   ===================================================================== */
/* MD5 (RFC 1321) : nécessaire aux révisions 2 à 4, absent de WebCrypto */
export const md5 = (() => {
  const K = new Uint32Array(64), R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  return d => {
    const n = d.length, len = ((n + 8) >>> 6 << 6) + 64, m = new Uint8Array(len);
    m.set(d); m[n] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(len - 8, (n * 8) >>> 0, true); dv.setUint32(len - 4, Math.floor(n / 536870912), true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const W = new Uint32Array(16);
    for (let o = 0; o < len; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
        else { F = C ^ (B | ~D); g = (7 * i) & 15; }
        const t = D; D = C; C = B;
        const x = (A + F + K[i] + W[g]) >>> 0, r = R[(i >> 4) * 4 + (i & 3)];
        B = (B + ((x << r) | (x >>> (32 - r)))) >>> 0; A = t;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16), ov = new DataView(out.buffer);
    [a0, b0, c0, d0].forEach((v, i) => ov.setUint32(i * 4, v, true));
    return out;
  };
})();
export function rc4(key, data) {
  const S = new Uint8Array(256); for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t;
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}
/* AES-CBC sans contrôle du remplissage : WebCrypto l'exige, on ajoute donc un
   bloc de remplissage valide calculé, puis on le retire. */
export async function aesDecRaw(key, iv, data) {
  if (!data.length || data.length % 16) data = data.slice(0, data.length - data.length % 16);
  if (!data.length) return new Uint8Array(0);
  const last = data.slice(data.length - 16), pad = new Uint8Array(16).fill(16);
  for (let i = 0; i < 16; i++) pad[i] ^= last[i];
  const extra = (await Crypt.aesCbc(key, new Uint8Array(16), pad, true));
  const k = await crypto.subtle.importKey("raw", key, "AES-CBC", false, ["decrypt"]);
  const out = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv }, k, Crypt.cat(data, extra)));
  return out;   /* le bloc ajouté est déjà retiré par WebCrypto */
}
export const unpad = d => { const n = d[d.length - 1]; return n >= 1 && n <= 16 && n <= d.length && d.slice(d.length - n).every(x => x === n) ? d.slice(0, d.length - n) : d; };
export const PDF_PAD = Uint8Array.from([0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08,
  0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A]);
export const sameBytes = (a, b, n) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };

export const Unlock = {
  /* analyse sans décoder : un objet par objet, avec traitement des flux à la volée */
  parser(bytes, onObj) {
    const L = window.PDFLib, p = L.PDFParser.forBytesWithOptions(bytes, 200, false);
    const ENDOBJ = Array.from("endobj", c => c.charCodeAt(0)), T = L.PDFName.of("Type");
    p.parseIndirectObject = async function () {
      const ref = this.parseIndirectObjectHeader();
      this.skipWhitespaceAndComments();
      let obj = this.parseObject();
      this.skipWhitespaceAndComments();
      this.matchKeyword(ENDOBJ);
      const type = obj instanceof L.PDFRawStream ? obj.dict.lookup(T) : null;
      if (type === L.PDFName.of("XRef")) { L.PDFXRefStreamParser.forStream(obj).parseIntoContext(); return ref; }
      if (onObj) obj = await onObj(ref, obj, type);
      if (onObj && type === L.PDFName.of("ObjStm")) { await L.PDFObjectStreamParser.forStream(obj, this.shouldWaitForTick).parseIntoContext(); return ref; }
      this.context.assign(ref, obj);
      return ref;
    };
    return p;
  },
  /* paramètres de chiffrement, ou null si le document n'est pas chiffré */
  async info(bytes) {
    const L = (await pdfLib());
    const ctx = await Unlock.parser(bytes, null).parseDocument();
    const ref = ctx.trailerInfo.Encrypt;
    if (!ref) return null;
    const E = ctx.lookup(ref);
    if (!(E instanceof L.PDFDict)) return null;
    const g = k => E.lookup(L.PDFName.of(k)), num = (k, d) => { const v = g(k); return v instanceof L.PDFNumber ? v.asNumber() : d; };
    const str = k => { const v = g(k); return v && v.asBytes ? v.asBytes() : new Uint8Array(0); };
    const filter = g("Filter");
    if (filter && filter.asString() !== "/Standard") throw new Error("protection « " + filter.asString().slice(1) + " » non prise en charge (certificat)");
    const V = num("V", 0), R = num("R", 2);
    let id0 = new Uint8Array(0);
    const ID = ctx.trailerInfo.ID ? ctx.lookup(ctx.trailerInfo.ID) : null;
    if (ID instanceof L.PDFArray && ID.size()) { const x = ID.lookup(0); if (x && x.asBytes) id0 = x.asBytes(); }
    /* méthode par filtre de chiffrement (V4 et V5) */
    const cfm = name => {
      if (V < 4) return "rc4";
      if (!name || name === "/Identity") return "none";
      const CF = g("CF"), cf = CF instanceof L.PDFDict ? CF.lookup(L.PDFName.of(name.slice(1))) : null;
      const m = cf instanceof L.PDFDict && cf.lookup(L.PDFName.of("CFM")) ? cf.lookup(L.PDFName.of("CFM")).asString() : "/None";
      return { "/V2": "rc4", "/AESV2": "aes128", "/AESV3": "aes256" }[m] || "none";
    };
    const nm = k => { const v = g(k); return v instanceof L.PDFName ? v.asString() : null; };
    const em = g("EncryptMetadata");
    return { ref, V, R, P: num("P", -1) | 0, n: V === 1 ? 5 : Math.max(5, Math.min(16, num("Length", 40) / 8)),
      O: str("O"), U: str("U"), OE: str("OE"), UE: str("UE"), id0,
      encMeta: !(em instanceof L.PDFBool) || em.asBoolean(),
      stm: cfm(nm("StmF") || "/Identity"), str: cfm(nm("StrF") || "/Identity") };
  },
  /* clé de chiffrement si le mot de passe est bon : { key, owner } ; sinon null */
  async key(E, password) {
    if (E.R >= 5) {
      const pw = new TextEncoder().encode((password || "").normalize("NFKC")).slice(0, 127);
      const H = E.R === 5 ? (p, salt, u) => Crypt.sha("SHA-256", Crypt.cat(p, salt, u)) : (p, salt, u) => Crypt.hash(p, salt, u);
      const U48 = E.U.slice(0, 48), O = E.O, U = E.U;
      if (sameBytes(await H(pw, O.slice(32, 40), U48), O, 32))
        return { key: await aesDecRaw(await H(pw, O.slice(40, 48), U48), new Uint8Array(16), E.OE.slice(0, 32)), owner: true };
      if (sameBytes(await H(pw, U.slice(32, 40), new Uint8Array(0)), U, 32))
        return { key: await aesDecRaw(await H(pw, U.slice(40, 48), new Uint8Array(0)), new Uint8Array(16), E.UE.slice(0, 32)), owner: false };
      return null;
    }
    const latin = s => Uint8Array.from(Array.from(s || ""), c => { const x = c.codePointAt(0); return x < 256 ? x : 63; }).slice(0, 32);
    const padded = pw => Crypt.cat(pw, PDF_PAD).slice(0, 32);
    /* algorithme 2 : clé à partir du mot de passe utilisateur (complété) */
    const fileKey = pp => {
      const P4 = new Uint8Array(4); new DataView(P4.buffer).setInt32(0, E.P, true);
      let k = md5(Crypt.cat(pp, E.O.slice(0, 32), P4, E.id0, E.R >= 4 && !E.encMeta ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array(0)));
      if (E.R >= 3) for (let i = 0; i < 50; i++) k = md5(k.slice(0, E.n));
      return k.slice(0, E.n);
    };
    /* algorithmes 4 et 5 : contrôle de U */
    const userOk = k => {
      if (E.R === 2) return sameBytes(rc4(k, PDF_PAD), E.U, 32);
      let x = rc4(k, md5(Crypt.cat(PDF_PAD, E.id0)));
      for (let i = 1; i <= 19; i++) x = rc4(k.map(b => b ^ i), x);
      return sameBytes(x, E.U, 16);
    };
    /* algorithme 7 : mot de passe propriétaire -> mot de passe utilisateur */
    let ok = fileKey(padded(latin(password)));
    if (userOk(ok)) {
      /* le mot de passe utilisateur peut aussi être celui du propriétaire : on le vérifie */
      return { key: ok, owner: await Unlock.isOwner(E, latin(password), padded, fileKey, userOk) };
    }
    if (await Unlock.isOwner(E, latin(password), padded, fileKey, userOk)) {
      return { key: Unlock._ownerKey, owner: true };
    }
    return null;
  },
  async isOwner(E, pw, padded, fileKey, userOk) {
    let k = md5(padded(pw));
    if (E.R >= 3) for (let i = 0; i < 50; i++) k = md5(k);
    k = k.slice(0, E.n);
    let x = E.O.slice(0, 32);
    if (E.R === 2) x = rc4(k, x);
    else for (let i = 19; i >= 0; i--) x = rc4(k.map(b => b ^ i), x);
    const fk = fileKey(x);
    if (userOk(fk)) { Unlock._ownerKey = fk; return true; }
    return false;
  },
  /* droits accordés sans le mot de passe propriétaire (bits 4 : modifier, 6 : annoter) */
  canEdit: E => (E.P & 8) !== 0 || (E.P & 32) !== 0,
  /* document déchiffré, prêt pour pdf.js et pdf-lib */
  async decrypt(bytes, E, key) {
    const L = (await pdfLib());
    const objKey = (ref, aes) => {
      if (E.R >= 5) return key;
      const n = ref.objectNumber, g = ref.generationNumber;
      return md5(Crypt.cat(key, Uint8Array.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255]),
        aes ? Uint8Array.from([0x73, 0x41, 0x6C, 0x54]) : new Uint8Array(0))).slice(0, Math.min(E.n + 5, 16));
    };
    const dec = async (ref, how, data) => {
      if (how === "none") return data;
      if (how === "rc4") return rc4(objKey(ref, false), data);
      if (data.length < 32) return new Uint8Array(0);
      return unpad(await aesDecRaw(objKey(ref, true), data.slice(0, 16), data.slice(16)));
    };
    const decStrings = async (ref, o) => {
      if (o instanceof L.PDFString || o instanceof L.PDFHexString) return L.PDFHexString.of(Crypt.hex(await dec(ref, E.str, o.asBytes())));
      if (o instanceof L.PDFDict) { for (const [k, v] of o.entries()) o.set(k, await decStrings(ref, v)); return o; }
      if (o instanceof L.PDFArray) { for (let i = 0; i < o.size(); i++) o.set(i, await decStrings(ref, o.get(i))); return o; }
      return o;
    };
    const encNum = E.ref.objectNumber, META = L.PDFName.of("Metadata");
    const parser = Unlock.parser(bytes, async (ref, obj, type) => {
      if (ref.objectNumber === encNum) return obj;                       /* dictionnaire de chiffrement */
      if (obj instanceof L.PDFRawStream) {
        await decStrings(ref, obj.dict);
        if (type === META && !E.encMeta) return obj;
        return L.PDFRawStream.of(obj.dict, await dec(ref, E.stm, obj.contents));
      }
      return decStrings(ref, obj);
    });
    const ctx = await parser.parseDocument();
    ctx.delete(E.ref);
    delete ctx.trailerInfo.Encrypt;
    return L.PDFWriter.forContext(ctx, 200).serializeToBuffer();
  }
};

