/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { pdfLib } from "../core/outils.js";
/* =============================================== chiffrement AES-256 (R6)
   Norme ISO 32000-2, gestionnaire de sécurité standard, révision 6.
   Calculs faits par le navigateur (WebCrypto), rien n'est envoyé. */
export const Crypt = {
  rnd: n => crypto.getRandomValues(new Uint8Array(n)),
  cat(...a) { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; },
  async sha(alg, d) { return new Uint8Array(await crypto.subtle.digest(alg, d)); },
  async aesCbc(key, iv, data, noPad) {
    const k = await crypto.subtle.importKey("raw", key, "AES-CBC", false, ["encrypt"]);
    const out = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, k, data));
    return noPad ? out.slice(0, data.length) : out;        /* sans remplissage : on retire le bloc ajouté */
  },
  /* algorithme 2.B (ISO 32000-2, 7.6.4.3.4) */
  async hash(pwd, salt, udata) {
    let k = await Crypt.sha("SHA-256", Crypt.cat(pwd, salt, udata)), e = new Uint8Array(0);
    let i = 0;
    while (i < 64 || e[e.length - 1] > i - 32) {
      const k1 = Crypt.cat(pwd, k, udata), big = new Uint8Array(k1.length * 64);
      for (let j = 0; j < 64; j++) big.set(k1, j * k1.length);
      e = await Crypt.aesCbc(k.slice(0, 16), k.slice(16, 32), big, true);
      let s = 0; for (let j = 0; j < 16; j++) s += e[j];
      k = await Crypt.sha(["SHA-256", "SHA-384", "SHA-512"][s % 3], e);
      i++;
    }
    return k.slice(0, 32);
  },
  hex: b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("")
};
export async function encryptPdf(bytes, password) {
  if (!window.crypto || !crypto.subtle) throw new Error("chiffrement indisponible (connexion non sécurisée)");
  const L = (await pdfLib());
  const pwd = new TextEncoder().encode(password).slice(0, 127);
  const fileKey = Crypt.rnd(32);
  /* U, UE */
  const uvs = Crypt.rnd(8), uks = Crypt.rnd(8);
  const U = Crypt.cat(await Crypt.hash(pwd, uvs, new Uint8Array(0)), uvs, uks);
  const UE = await Crypt.aesCbc(await Crypt.hash(pwd, uks, new Uint8Array(0)), new Uint8Array(16), fileKey, true);
  /* O, OE (mot de passe propriétaire = même mot de passe) */
  const ovs = Crypt.rnd(8), oks = Crypt.rnd(8);
  const O = Crypt.cat(await Crypt.hash(pwd, ovs, U), ovs, oks);
  const OE = await Crypt.aesCbc(await Crypt.hash(pwd, oks, U), new Uint8Array(16), fileKey, true);
  /* Perms : P (tous droits) + « adb », chiffré AES-256 en mode ECB (un bloc = CBC à IV nul) */
  const P = -4;
  const perms = new Uint8Array(16);
  new DataView(perms.buffer).setInt32(0, P, true);
  perms.set([0xFF, 0xFF, 0xFF, 0xFF, 0x54, 0x61, 0x64, 0x62], 4);
  perms.set(Crypt.rnd(4), 12);
  const Perms = await Crypt.aesCbc(fileKey, new Uint8Array(16), perms, true);

  const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const encBytes = async d => { const iv = Crypt.rnd(16); return Crypt.cat(iv, await Crypt.aesCbc(fileKey, iv, d)); };
  const encObj = async o => {
    if (o instanceof L.PDFString || o instanceof L.PDFHexString) return L.PDFHexString.of(Crypt.hex(await encBytes(o.asBytes())));
    if (o instanceof L.PDFDict) { for (const [k, v] of o.entries()) o.set(k, await encObj(v)); return o; }
    if (o instanceof L.PDFArray) { for (let i = 0; i < o.size(); i++) o.set(i, await encObj(o.get(i))); return o; }
    return o;
  };
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof L.PDFRawStream) {
      await encObj(obj.dict);
      ctx.assign(ref, L.PDFRawStream.of(obj.dict, await encBytes(obj.contents)));
    } else if (obj instanceof L.PDFStream) {
      throw new Error("flux non pris en charge pour le chiffrement");
    } else await encObj(obj);
  }
  const hexs = b => L.PDFHexString.of(Crypt.hex(b));
  const encDict = ctx.obj({
    Filter: "Standard", V: 5, R: 6, Length: 256, P,
    CF: { StdCF: { AuthEvent: "DocOpen", CFM: "AESV3", Length: 32 } }, StmF: "StdCF", StrF: "StdCF",
    EncryptMetadata: true
  });
  encDict.set(L.PDFName.of("O"), hexs(O)); encDict.set(L.PDFName.of("U"), hexs(U));
  encDict.set(L.PDFName.of("OE"), hexs(OE)); encDict.set(L.PDFName.of("UE"), hexs(UE));
  encDict.set(L.PDFName.of("Perms"), hexs(Perms));
  const encRef = ctx.register(encDict);
  ctx.trailerInfo.Encrypt = encRef;
  const id = hexs(Crypt.rnd(16));
  ctx.trailerInfo.ID = ctx.obj([id, id]);
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}

