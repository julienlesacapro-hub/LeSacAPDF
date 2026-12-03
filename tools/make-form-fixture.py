# Crée tests/fixtures/formulaire.pdf : petit formulaire AcroForm qui réunit les cas
# qui faisaient perdre des saisies à l'enregistrement et à l'impression (version 5.0.1) :
#   « Choix »   : un champ, deux cases à cocher de valeurs différentes (/Choix1, /Choix2)
#   « Statut »  : boutons radio avec liste /Opt aux libellés identiques (états /0 /1 /2)
#   « Accord »  : case à cocher sans apparence enregistrée (/AP absent)
#   « Date »    : texte en peigne, 8 caractères au plus (MaxLen 8, Comb)
#   « CP »      : texte limité à 5 caractères
#   « Nom »     : texte libre
#   « Signature » : zone de signature électronique (/Sig)
# Usage : python3 tools/make-form-fixture.py tests/fixtures/formulaire.pdf   (pikepdf)
import sys
import pikepdf
from pikepdf import Array, Dictionary, Name, Stream, String

pdf = pikepdf.new()
W, H = 595, 842
helv = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica,
                                    Encoding=Name.WinAnsiEncoding))
zadb = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.ZapfDingbats))

labels = [(60, 780, "Formulaire de test LeSacAPDF"), (60, 730, "Choix :"), (60, 680, "Statut :"),
          (60, 630, "Accord :"), (60, 580, "Date (JJMMAAAA) :"), (60, 530, "Code postal :"),
          (60, 480, "Nom :"), (60, 420, "Signature :")]
txt = "".join(f"BT /F1 12 Tf {x} {y} Td ({t}) Tj ET\n" for x, y, t in labels)
page = pdf.make_indirect(Dictionary(
    Type=Name.Page, MediaBox=Array([0, 0, W, H]),
    Resources=Dictionary(Font=Dictionary(F1=helv)),
    Contents=pdf.make_stream(txt.encode("latin-1")), Annots=Array()))
pdf.pages.append(pikepdf.Page(page))
page = pdf.pages[0].obj


def ap(state):
    """apparence d'une case : coche (état « coché ») et cadre seul (Off)"""
    box = b"0 g 0.5 w 0.5 0.5 13 13 re S"
    on = Stream(pdf, box + b" BT /ZaDb 11 Tf 2 3 Td (4) Tj ET")
    off = Stream(pdf, box)
    for s in (on, off):
        s.Type, s.Subtype, s.BBox = Name.XObject, Name.Form, Array([0, 0, 14, 14])
        s.Resources = Dictionary(Font=Dictionary(ZaDb=zadb))
    return Dictionary(N=Dictionary({"/" + state: pdf.make_indirect(on), "/Off": pdf.make_indirect(off)}))


fields = Array()


def widget(rect, parent=None, **kw):
    w = Dictionary(Type=Name.Annot, Subtype=Name.Widget, Rect=Array(rect), F=4, P=page, **kw)
    if parent is not None:
        w.Parent = parent
    w = pdf.make_indirect(w)
    page.Annots.append(w)
    return w


def group(name, states, ff=0, opt=None, x0=200, y=726):
    f = pdf.make_indirect(Dictionary(FT=Name.Btn, T=String(name), Ff=ff, V=Name.Off, Kids=Array()))
    if opt:
        f.Opt = Array([String(o) for o in opt])
    for i, st in enumerate(states):
        w = widget([x0 + 60 * i, y, x0 + 60 * i + 14, y + 14], f, AS=Name.Off, AP=ap(st), MK=Dictionary(CA=String("4")))
        f.Kids.append(w)
    fields.append(f)


group("Choix", ["Choix1", "Choix2"])
group("Statut", ["0", "1", "2"], ff=49152, opt=["Choix1", "Choix1", "Choix1"], y=676)

# case sans apparence (fréquent dans les formulaires InDesign) : champ et widget fusionnés
fields.append(widget([200, 626, 214, 640], FT=Name.Btn, T=String("Accord"), AS=Name.Off, MK=Dictionary(CA=String("4"))))


def text(name, rect, maxlen=0, comb=False):
    kw = dict(FT=Name.Tx, T=String(name), DA=String("/Helv 11 Tf 0 g"), V=String(""))
    if maxlen:
        kw["MaxLen"] = maxlen
    if comb:
        kw["Ff"] = 1 << 24
    fields.append(widget(rect, **kw))


text("Date", [200, 572, 360, 592], maxlen=8, comb=True)
text("CP", [200, 522, 280, 542], maxlen=5)
text("Nom", [200, 472, 450, 492])
fields.append(widget([200, 380, 400, 430], FT=Name.Sig, T=String("Signature")))

pdf.Root.AcroForm = Dictionary(Fields=fields, DA=String("/Helv 0 Tf 0 g"),
                               DR=Dictionary(Font=Dictionary(Helv=helv, ZaDb=zadb)))
pdf.save(sys.argv[1] if len(sys.argv) > 1 else "tests/fixtures/formulaire.pdf")
