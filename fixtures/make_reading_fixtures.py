# /// script
# dependencies = ["pymupdf", "pillow", "numpy"]
# ///
"""Fixtures for text recognition and contents detection.

uv run make_reading_fixtures.py

Scans are born-digital pages rendered to images and then damaged, so the true text is known.
out/reading/truth.json holds each scan's text and each document's contents list.
"""
import io, json, math, os
import numpy as np
import pymupdf
from PIL import Image, ImageFilter

out = "out/reading"
os.makedirs(out, exist_ok=True)
truth = {"scans": {}, "contents": {}}
W, H = 595, 842

PARAS = """The harbour authority published its first tide tables in 1868, after three winters of careful observation from the old customs pier. Two clerks read the gauge every quarter of an hour and copied the figures into ledgers that still survive in the county archive.
Shipping companies were quick to see the value of the tables. Insurance premiums on coal vessels fell by nearly 12% within a year, and the number of groundings on the northern bar dropped from nineteen to four.
Not everyone welcomed the change. Local pilots, who had sold their knowledge of the channel for generations, complained that a printed sheet could not feel the wind or judge the swell. Their petition of March 1871 carries sixty-two signatures.
The engineer Margaret Holloway answered them in a short pamphlet. She agreed that no table replaces judgement, but argued that judgement improves when it starts from a reliable measurement rather than from memory.
Her method was simple enough to explain in a page. Each reading was compared with the predicted height, the difference was recorded beside the barometric pressure, and a monthly average corrected the following year's prediction.
By the end of the century the same approach had spread to seventeen ports. Visitors from Rotterdam, Bergen and Lisbon came to inspect the gauge house, and several took drawings of the float mechanism home with them.
The original instrument was removed in 1934 when the pier was rebuilt in concrete. It spent forty years in a storeroom before a volunteer recognised the brass drum and returned it to working order.
Today the station reports automatically every six minutes. The ledgers have been photographed and transcribed, giving researchers one of the longest continuous sea-level records on the coast, with fewer than thirty missing days.""".split("\n")

RUSSIAN = """Портовое управление опубликовало первые таблицы приливов после трёх зим внимательных наблюдений. Два служащих каждые четверть часа записывали показания прибора в толстые книги.
Судовладельцы быстро оценили пользу новых таблиц. За один год число аварий у северной отмели заметно сократилось, а страховые взносы стали ниже.
Сегодня станция передаёт данные автоматически каждые шесть минут, и учёные всего мира пользуются этими записями."""
DEJAVU = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def flow(page, rect, paras, size=11, font="tiro", fontfile=None, gap=8):
    y = rect.y0
    for p in paras:
        room = page.insert_textbox(pymupdf.Rect(rect.x0, y, rect.x1, rect.y1), p, fontsize=size, fontname=font, fontfile=fontfile, align=0)
        if room < 0:
            break
        y = rect.y1 - room + gap


def image_of(page, dpi=200):
    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
    return Image.frombytes("L", (pix.width, pix.height), pix.samples)


def scan(name, images, texts, extra=None, quality=80, probe=None):
    d = pymupdf.open()
    for k, im in enumerate(images):
        w, h = im.width * W / 1654, im.height * W / 1654  # 200 dpi
        p = d.new_page(width=w, height=h)
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=quality)
        p.insert_image(p.rect, stream=buf.getvalue())
        if extra:
            extra(p, k)
    d.save(f"{out}/{name}.pdf", garbage=3, deflate=True)
    # `probe` is a phrase and where its middle must be found on the scanned page.
    truth["scans"][name] = {"pages": texts, "probe": probe}


def one_column():
    d = pymupdf.open()
    p = d.new_page(width=W, height=H)
    p.insert_text((72, 90), "A Short History of the Tide Gauge", fontsize=20, fontname="tibo")
    flow(p, pymupdf.Rect(72, 115, 523, 780), PARAS, 11.5)
    return p, d


def noisy(im, seed=1):
    """Shadow towards one corner, faded ink, paper grain and slight blur: a phone photo of a page."""
    rng = np.random.default_rng(seed)
    a = np.asarray(im.filter(ImageFilter.GaussianBlur(0.8)), dtype=np.float32) / 255
    h, w = a.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    light = 1 - 0.68 * ((x / w) * 0.6 + (y / h) * 0.4) ** 1.5
    a = (0.35 + 0.65 * a) * light
    a += rng.normal(0, 0.05, a.shape)
    return Image.fromarray((a.clip(0, 1) * 255).astype(np.uint8))


p1, keep = one_column()
clean, text = image_of(p1), p1.get_text()


def find(page, phrase, turn=lambda x, y: (x, y)):
    r = page.search_for(phrase)[0]
    x, y = turn((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)
    return {"text": phrase, "x": x, "y": y}


def tilt(deg):  # PIL turns counter-clockwise about the centre
    a = math.radians(deg)
    return lambda x, y: (W / 2 + (x - W / 2) * math.cos(a) + (y - H / 2) * math.sin(a), H / 2 - (x - W / 2) * math.sin(a) + (y - H / 2) * math.cos(a))


P = "brass drum"
scan("scan-clean", [clean], [text], probe=find(p1, P))
scan("scan-skew", [clean.rotate(2, Image.BICUBIC, expand=False, fillcolor=250)], [text], probe=find(p1, P, tilt(2)))
scan("scan-sideways", [clean.transpose(Image.ROTATE_90)], [text], probe=find(p1, P, lambda x, y: (y, W - x)))
scan("scan-upside-down", [clean.transpose(Image.ROTATE_180)], [text], probe=find(p1, P, lambda x, y: (W - x, H - y)))
scan("scan-noisy", [noisy(clean)], [text], quality=70, probe=find(p1, P))

# Two columns with uneven paragraph breaks, so reading straight across scrambles the text.
two = pymupdf.open()
p = two.new_page(width=W, height=H)
p.insert_text((60, 80), "Tides and the Port: Two Centuries of Record", fontsize=18, fontname="tibo")
flow(p, pymupdf.Rect(60, 105, 288, 790), PARAS[:5], 10)
flow(p, pymupdf.Rect(307, 105, 535, 790), PARAS[3:][::-1], 10)
left = p.get_text(clip=pymupdf.Rect(0, 100, 297, H))
right = p.get_text(clip=pymupdf.Rect(298, 100, W, H))
two_text = "Tides and the Port: Two Centuries of Record\n" + left + right
scan("scan-columns", [image_of(p)], [two_text], probe=find(p, P))
scan("scan-columns-skew", [image_of(p).rotate(-1.6, Image.BICUBIC, fillcolor=250)], [two_text], probe=find(p, P, tilt(-1.6)))

# A scan that already has a little real text: a typed header and a page number.
def header(page, k):
    page.insert_text((72, 40), "Exhibit 14 - Received 3 May 2021", fontsize=9, fontname="helv")
    page.insert_text((290, 815), f"{k + 1}", fontsize=9, fontname="helv")
scan("scan-header", [clean], [text], header, probe=find(p1, P))

ru = pymupdf.open()
p = ru.new_page(width=W, height=H)
flow(p, pymupdf.Rect(72, 80, 523, 780), RUSSIAN.split("\n"), 12, "dj", DEJAVU)
scan("scan-russian", [image_of(p)], [p.get_text()], probe=find(p, "учёные"))


# ---------- contents ----------

def entry(title, page, level=0, y=None):
    return {"title": title, "page": page, "level": level}


class Report:
    """Lays out headings and body text, recording where each heading lands."""

    def __init__(self, header=None, footer=True):
        self.d, self.y, self.list = pymupdf.open(), 0, []
        self.header, self.footer = header, footer
        self.k = 0

    def page(self):
        self.p = self.d.new_page(width=W, height=H)
        self.y = 90
        if self.header:
            self.p.insert_text((72, 45), self.header, fontsize=9, fontname="hebo")
        if self.footer:
            self.p.insert_text((290, 810), str(len(self.d)), fontsize=9, fontname="helv")

    def heading(self, title, level, size, font="hebo"):
        if self.y > 680:
            self.page()
        self.y += size + 8
        self.p.insert_text((72, self.y), title, fontsize=size, fontname=font)
        self.y += 10
        self.list.append(entry(title, len(self.d) - 1, level))

    def body(self, n):
        for _ in range(n):
            t = PARAS[self.k % len(PARAS)]
            self.k += 1
            if self.y > 690:
                self.page()
            room = self.p.insert_textbox(pymupdf.Rect(72, self.y, 523, 780), t, fontsize=10.5, fontname="helv")
            self.y = 780 - room + 8


SECTIONS = [
    ("Introduction", ["Purpose of the study", "Sources"]),
    ("Measuring the tide", ["The float gauge", "Correcting for pressure", "Errors in the early ledgers"]),
    ("Effects on shipping", ["Insurance", "Groundings"]),
    ("The pilots' objection", []),
    ("Later instruments", ["Concrete pier of 1934", "Automatic reporting"]),
    ("Conclusions", []),
]

# Headings by size and weight, a running header, no bookmarks.
r = Report(header="Tide Gauge Review 2024")
r.page()
for title, subs in SECTIONS:
    r.heading(title, 0, 18)
    r.body(3)
    for s in subs:
        r.heading(s, 1, 13)
        r.body(3)
r.d.save(f"{out}/report-headings.pdf", garbage=3, deflate=True)
truth["contents"]["report-headings"] = r.list
report = r.d
scan("scan-report", [image_of(q) for q in report], [q.get_text() for q in report])
truth["contents"]["scan-report"] = r.list

# Numbered headings in bold at body size: only weight and numbering set them apart.
r = Report()
r.page()
for i, (title, subs) in enumerate(SECTIONS, 1):
    r.heading(f"{i}. {title}", 0, 10.5)
    r.body(3)
    for j, s in enumerate(subs, 1):
        r.heading(f"{i}.{j} {s}", 1, 10.5)
        r.body(2)
r.d.save(f"{out}/report-numbered.pdf", garbage=3, deflate=True)
truth["contents"]["report-numbered"] = r.list

# A book: cover, preface (roman numbers) and a printed contents page, so printed page 1 is
# PDF page 6. No labels and no links: the offset has to be found.
r = Report(footer=False)
FRONT = 5
for i, (title, subs) in enumerate(SECTIONS, 1):
    r.page()
    r.heading(f"Chapter {i}: {title}", 0, 20)
    r.body(5)
    for s in subs:
        r.heading(s, 1, 13)
        r.body(4)
book = pymupdf.open()
p = book.new_page(width=W, height=H)
p.insert_text((72, 300), "The Tide Gauge", fontsize=34, fontname="tibo")
p.insert_text((72, 340), "A history of measurement", fontsize=16, fontname="tiro")
p = book.new_page(width=W, height=H)
flow(p, pymupdf.Rect(72, 600, 523, 780), ["Set in Times and Helvetica. First printed in 2024 for the harbour trust."], 9)
p = book.new_page(width=W, height=H)
p.insert_text((72, 100), "Contents", fontsize=22, fontname="hebo")
y = 140
for e in r.list:
    y += 21
    x = 72 + e["level"] * 18
    size = 11
    p.insert_text((x, y), e["title"], fontsize=size, fontname="helv")
    num = str(e["page"] + 1)
    a = x + pymupdf.get_text_length(e["title"], "helv", size) + 6
    b = 523 - pymupdf.get_text_length(num, "helv", size)
    dots = "." * int((b - 6 - a) / pymupdf.get_text_length(".", "helv", size))
    p.insert_text((b - 6 - pymupdf.get_text_length(dots, "helv", size), y), dots, fontsize=size, fontname="helv")
    p.insert_text((b, y), num, fontsize=size, fontname="helv")
for k in range(2):
    p = book.new_page(width=W, height=H)
    if k == 0:
        p.insert_text((72, 100), "Preface", fontsize=20, fontname="hebo")
    flow(p, pymupdf.Rect(72, 125, 523, 760), PARAS[k * 3 : k * 3 + 4], 10.5, "helv")
    p.insert_text((290, 810), ["iv", "v"][k], fontsize=9, fontname="helv")
book.insert_pdf(r.d)
for i in range(FRONT, len(book)):
    book[i].insert_text((290, 810), str(i - FRONT + 1), fontsize=9, fontname="helv")
book.save(f"{out}/book-contents.pdf", garbage=3, deflate=True)
truth["contents"]["book-contents"] = [entry(e["title"], e["page"] + FRONT, e["level"]) for e in r.list]
scan("scan-book", [image_of(q) for q in book], [q.get_text() for q in book])
truth["contents"]["scan-book"] = truth["contents"]["book-contents"]

# ---------- books with parts, as publishers set them ----------

class Book:
    """Front matter, a printed contents page and short chapters with running headers.

    `style` picks how the contents page is set:
      parts    "PART ONE" and its title centred without a page number, then "1. Title  12"
      romans   "I  Title  1" and "1  Title  3" from the same left edge, sections indented
      hanging  chapter numbers in their own column, long titles wrapped, sections indented
      plain    no numbers at all: parts in capitals, chapters and sections by indent
      none     no contents page: only the headings in the body
    """

    PARTS = [
        ("Where Harbours Go Wrong", [("Pilots and Unsuccessful Captains", ["Guessing the depth", "Following the crowd"]), ("The Nature of the Coast Works Against Sailors", ["Up-front charges", "Short-term tides"]), ("Rules of Thumb and Their Dangers", [])]),
        ("A Philosophy of Measurement", [("Defining Your Goals at Sea", ["Aim for safety first"]), ("The Importance of a Margin of Water Beneath the Keel in Every Season of the Year", ["Why depth matters", "How much is enough"]), ("At the Root of a Measured Approach", [])]),
        ("The Process of Taking Soundings", [("Research: The Challenge of Finding Good Anchorage", ["Where to look"]), ("Tables and Trading Routes", []), ("Repairing the Gauge", ["Costs of delay", "Partial repairs"])]),
    ]
    WORDS = ["ONE", "TWO", "THREE"]
    ROMAN = ["I", "II", "III"]

    def __init__(self, name, style):
        self.name, self.style = name, style
        self.d, self.list, self.rows = pymupdf.open(), [], []
        self.k = 0
        self.body()
        self.front()
        self.write()

    def text(self, y, n=2):
        for _ in range(n):
            t = PARAS[self.k % len(PARAS)]
            self.k += 1
            y = 760 - self.p.insert_textbox(pymupdf.Rect(80, y, 515, 760), t, fontsize=11, fontname="tiro") + 8
        return y

    def page(self, running=None):
        self.p = self.d.new_page(width=W, height=H)
        n = len(self.d)
        if running:
            left = n % 2 == 0
            self.p.insert_text((80, 50), f"{n}   THE MARGIN OF WATER" if left else running, fontsize=9, fontname="tiro")
            if not left:
                self.p.insert_text((500, 50), str(n), fontsize=9, fontname="tiro")
        else:
            self.p.insert_text((290, 810), str(n), fontsize=9, fontname="tiro")

    def add(self, title, level, kind, no=None):
        self.rows.append((title, len(self.d), level, kind, no))
        self.list.append([title, len(self.d) - 1, level])

    def centre(self, y, t, size, font="tiro"):
        self.p.insert_text(((W - pymupdf.get_text_length(t, font, size)) / 2, y), t, fontsize=size, fontname=font)

    def body(self):
        ch = 0
        for i, (part, chapters) in enumerate(self.PARTS):
            self.page()
            self.centre(300, f"PART {self.WORDS[i]}", 14)
            self.centre(335, part, 24, "tibo")
            self.add(part, 0, "part", i)
            for title, sections in chapters:
                ch += 1
                self.page()
                self.p.insert_text((80, 120), str(ch), fontsize=30, fontname="tibo")
                y = 760 - 0
                room = self.p.insert_textbox(pymupdf.Rect(80, 135, 515, 260), title, fontsize=22, fontname="tibo")
                y = 260 - room + 16
                self.add(title, 1, "chapter", ch)
                y = self.text(y, 1)
                for s in sections:
                    if y > 560:
                        self.page(title)
                        y = 90
                    y += 22
                    self.p.insert_text((80, y), s, fontsize=13, fontname="tibi")
                    self.add(s, 2, "section")
                    y = self.text(y + 8, 1)
                self.page(title)
                self.text(80, 2)
        self.page()
        self.p.insert_text((80, 120), "Glossary", fontsize=22, fontname="tibo")
        self.add("Glossary", 0, "back")
        self.text(140, 2)

    def right(self, y, x, title, n, size, font):
        """A row with its page number on the right; long titles wrap."""
        words, line = title.split(), ""
        lines = []
        for w in words:
            if pymupdf.get_text_length(f"{line} {w}", font, size) > 400 - (x - 90):
                lines.append(line)
                line = w
            else:
                line = f"{line} {w}".strip()
        lines.append(line)
        for t in lines:
            self.p.insert_text((x, y), t, fontsize=size, fontname=font)
            y += size * 1.25
        y -= size * 1.25
        self.p.insert_text((505 - pymupdf.get_text_length(str(n), font, size), y), str(n), fontsize=size, fontname=font)
        return y

    def front(self):
        body, self.d = self.d, pymupdf.open()
        self.p = self.d.new_page(width=W, height=H)
        self.centre(300, "The Margin of Water", 32, "tibo")
        self.p = self.d.new_page(width=W, height=H)
        self.text(560, 1)
        if self.style != "none":
            self.p = self.d.new_page(width=W, height=H)
            self.centre(100, "CONTENTS", 18)
            y = 150
            pre = {"title": "Preface", "n": "v"}
            y = self.right(y, 90, pre["title"], pre["n"], 11, "tiro") + 10
            for title, n, level, kind, no in self.rows:
                if y > 730:
                    self.p = self.d.new_page(width=W, height=H)
                    y = 90
                y += 17
                st = self.style
                if kind == "part":
                    y += 12
                    if st == "parts":
                        self.centre(y, f"PART {self.WORDS[no]}", 11)
                        y += 16
                        self.centre(y, title, 12, "tibo")
                        y += 6
                    elif st == "romans":
                        self.p.insert_text((90, y), self.ROMAN[no], fontsize=12, fontname="tibo")
                        y = self.right(y, 112, title, n, 12, "tibo")
                    elif st == "hanging":
                        y = self.right(y, 90, f"Part {self.ROMAN[no]}. {title}", n, 12, "tibo")
                    else:
                        self.p.insert_text((90, y), title.upper(), fontsize=11, fontname="tiro")
                elif kind == "chapter":
                    if st in ("parts", "romans"):
                        self.p.insert_text((90, y), f"{no}." if st == "parts" else str(no), fontsize=11, fontname="tiro")
                        y = self.right(y, 112, title, n, 11, "tiro")
                    elif st == "hanging":
                        self.p.insert_text((104 if no < 10 else 98, y), str(no), fontsize=11, fontname="tiro")
                        y = self.right(y, 126, title, n, 11, "tiro")
                    else:
                        y = self.right(y, 90, title, n, 11, "tiro")
                elif kind == "section":
                    y = self.right(y, {"plain": 108}.get(st, 140), title, n, 10, "tiit")
                else:
                    y = self.right(y + 12, 90, title, n, 11, "tiro")
        while len(self.d) < 5:
            self.p = self.d.new_page(width=W, height=H)
        self.p.insert_text((80, 120), "Preface", fontsize=22, fontname="tibo")
        self.text(140, 2)
        self.p.insert_text((290, 810), "v", fontsize=9, fontname="tiro")
        self.d.new_page(width=W, height=H)
        self.offset = len(self.d)
        self.d.insert_pdf(body)

    def write(self):
        want = [entry("Preface", self.offset - 2)]
        for (title, page, level), (_, _, _, kind, no) in zip(self.list, self.rows):
            if kind == "part":
                title = {"parts": f"PART {self.WORDS[no]}: {title}", "none": f"PART {self.WORDS[no]}: {title}", "romans": f"{self.ROMAN[no]} {title}", "hanging": f"Part {self.ROMAN[no]}. {title}", "plain": title.upper()}.get(self.style, title)
            want.append(entry(title, page + self.offset, level))
        self.d.save(f"{out}/{self.name}.pdf", garbage=3, deflate=True)
        truth["contents"][self.name] = want
        # Scanned a little crooked, each page its own way.
        images = [noisy(image_of(q).rotate([0.5, -0.7, 0.3, -0.4][k % 4], Image.BICUBIC, fillcolor=250), k) if k % 5 == 0 else image_of(q).rotate([0.5, -0.7, 0.3, -0.4][k % 4], Image.BICUBIC, fillcolor=250) for k, q in enumerate(self.d)]
        scan(f"scan-{self.name}", images, [q.get_text() for q in self.d], quality=60)
        truth["contents"][f"scan-{self.name}"] = want


for style in ["parts", "romans", "hanging", "plain", "none"]:
    Book(f"book-{style}", style)

# Things that must yield nothing: a letter, and an invoice whose rows end in numbers.
d = pymupdf.open()
p = d.new_page(width=W, height=H)
p.insert_text((72, 80), "Harbour Trust", fontsize=16, fontname="tibo")
p.insert_text((72, 98), "14 Quay Street, Northport", fontsize=10, fontname="tiro")
p.insert_text((400, 130), "12 March 2024", fontsize=11, fontname="tiro")
p.insert_text((72, 170), "Dear Ms Holloway,", fontsize=11, fontname="tiro")
p.insert_text((72, 196), "Re: Access to the gauge ledgers", fontsize=11, fontname="tibo")
flow(p, pymupdf.Rect(72, 210, 523, 640), PARAS[:4], 11)
p.insert_text((72, 670), "Yours sincerely,", fontsize=11, fontname="tiro")
p.insert_text((72, 720), "Edmund Clarke", fontsize=11, fontname="tibo")
p.insert_text((72, 735), "Archivist", fontsize=11, fontname="tiro")
for k in range(2):  # long enough that its length alone doesn't settle it
    p = d.new_page(width=W, height=H)
    p.insert_text((72, 60), "Harbour Trust", fontsize=9, fontname="tibo")
    flow(p, pymupdf.Rect(72, 90, 523, 760), PARAS[k * 3 :], 11)
d.save(f"{out}/letter.pdf")
truth["contents"]["letter"] = []

d = pymupdf.open()
for sheet in range(3):
  p = d.new_page(width=W, height=H)
  p.insert_text((72, 90), "INVOICE", fontsize=24, fontname="hebo")
  p.insert_text((72, 120), f"Invoice number {2041 + sheet}", fontsize=10, fontname="helv")
  for k, (item, n) in enumerate([("Brass float", 140), ("Chart paper, 12 rolls", 36), ("Pen assembly", 58), ("Calibration visit", 210), ("Travel", 45), ("Subtotal", 489), ("VAT", 98), ("Total", 587)]):
    p.insert_text((72, 180 + k * 22), item, fontsize=11, fontname="hebo" if k > 4 else "helv")
    p.insert_text((480, 180 + k * 22), str(n), fontsize=11, fontname="hebo" if k > 4 else "helv")
d.save(f"{out}/invoice.pdf")
truth["contents"]["invoice"] = []

# Bookmarks that share a page and differ only in height.
d = pymupdf.open()
p = d.new_page(width=W, height=H)
toc = []
for k in range(3):
    y = 100 + k * 220
    p.insert_text((72, y), f"Part {k + 1}", fontsize=16, fontname="hebo")
    flow(p, pymupdf.Rect(72, y + 10, 523, y + 190), PARAS[k : k + 2], 11)
    toc.append([1, f"Part {k + 1}", 1, {"kind": pymupdf.LINK_GOTO, "page": 0, "to": pymupdf.Point(0, y - 16), "zoom": 0}])
d.set_toc(toc)
d.save(f"{out}/bookmarks-one-page.pdf")

json.dump(truth, open(f"{out}/truth.json", "w"), ensure_ascii=False, indent=1)
print("wrote", len(os.listdir(out)), "files to", out)
