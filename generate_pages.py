import os

BASE_URL = "https://micro-barcode-tools.kdh8055.workers.dev"

PRESETS = [
    ("code128-barcode-generator", "Free CODE128 Barcode Generator", "CODE128", "SKU-2026-001", "Inventory Item", "$19.00", "Generate CODE128 barcodes for SKUs, shipping, and warehouse labels."),
    ("ean13-barcode-generator", "Free EAN-13 Barcode Generator", "EAN13", "8801234567893", "Retail Product", "$12.50", "Create global retail EAN-13 barcodes ready for packaging."),
    ("upc-barcode-generator", "Free UPC-A Barcode Generator", "UPC", "012345678905", "US Retail Item", "$24.99", "Generate standard US/Canada UPC-A barcodes for online and store sales."),
    ("code39-barcode-generator", "Free CODE39 Barcode Generator", "CODE39", "INV-10042", "Asset Tag", "", "Free CODE39 barcode maker for inventory and equipment tracking."),
    ("etsy-product-label-generator", "Etsy Product Barcode & Label Generator", "CODE128", "ETSY-001", "Handmade Soy Candle", "$18.00", "Create clean product stickers with SKU barcodes and prices for Etsy sellers."),
    ("amazon-sku-label-generator", "Amazon SKU Barcode Label Generator", "CODE128", "AMZ-SKU-09", "Store Item", "$29.00", "Fast browser-based SKU barcode generator for e-commerce sellers."),
    ("shopify-barcode-generator", "Shopify Product Barcode Generator", "CODE128", "SHOP-101", "Tote Bag", "$15.00", "Generate printable barcodes for Shopify POS and retail tags."),
    ("jewelry-tag-barcode-generator", "Jewelry Price Tag Barcode Generator", "CODE128", "JWL-405", "Silver Ring", "$45.00", "Compact CODE128 barcode labels tailored for jewelry hang tags."),
    ("candle-label-barcode-generator", "Candle Label Barcode Generator", "CODE128", "CND-08OZ", "Vanilla Candle 8oz", "$20.00", "Generate retail barcode stickers for candle jars and boxes."),
    ("clothing-hang-tag-barcode", "Clothing Hang Tag Barcode Generator", "CODE128", "APP-M-BLK", "Cotton Tee (M)", "$25.00", "Print-ready apparel SKU and price tag barcodes."),
    ("bakery-product-label-barcode", "Bakery & Food Label Barcode Generator", "EAN13", "8809876543210", "Artisan Cookie Box", "$8.50", "Simple EAN-13 retail barcodes for bakery and cafe packaging."),
    ("coffee-bag-barcode-generator", "Coffee Bag Retail Barcode Generator", "CODE128", "COF-250G", "Whole Bean 250g", "$16.00", "Create barcodes for specialty coffee bags and pouches."),
    ("soap-bar-label-barcode", "Handmade Soap Barcode Generator", "CODE128", "SOAP-LAV", "Lavender Soap Bar", "$7.00", "Clean barcode labels for handmade soap and skincare products."),
    ("asset-tag-barcode-generator", "Equipment Asset Tag Barcode Generator", "CODE39", "ASSET-0081", "Studio Gear", "", "Generate durable CODE39 asset tags for office and studio equipment."),
    ("library-book-barcode-generator", "Library Book Barcode Generator", "CODE39", "LIB-202601", "Book Title", "", "Create free CODE39 barcodes for personal or school library books."),
    ("warehouse-bin-barcode-generator", "Warehouse Bin Label Barcode Generator", "CODE128", "BIN-A1-04", "Shelf Location A1", "", "Print warehouse shelf and bin location barcodes instantly."),
    ("serial-number-barcode-generator", "Serial Number Barcode Generator", "CODE128", "SN-9004128", "Device Serial", "", "Convert product serial numbers into crisp SVG and PNG barcodes."),
    ("price-sticker-barcode-generator", "Retail Price Sticker Barcode Generator", "CODE128", "ITEM-772", "Gift Set", "$32.00", "Generate retail price stickers with scannable barcodes."),
    ("small-business-barcode-maker", "Small Business Barcode Maker (Free)", "CODE128", "SB-001", "Local Shop Item", "$14.00", "Free online barcode generator built for small business owners."),
    ("svg-barcode-generator-free", "Free SVG Vector Barcode Generator", "CODE128", "VEC-2026", "Vector Test", "", "Download crisp vector SVG barcodes for Adobe Illustrator and print."),
]

os.makedirs("templates", exist_ok=True)
with open("index.html", "r", encoding="utf-8") as f:
    base_html = f.read()

urls = [f"{BASE_URL}/"]

for slug, title, fmt, code, label, price, desc in PRESETS:
    page = base_html
    page = page.replace("<title>Free Barcode &amp; Product Label Generator (PNG &amp; SVG)</title>", f"<title>{title} | Free PNG &amp; SVG</title>")
    page = page.replace('content="Instantly generate print-ready CODE128, EAN-13, UPC, and CODE39 barcodes and product labels with SKU text. Free PNG and SVG download in your browser."', f'content="{desc}"')
    page = page.replace("<h1>Free Barcode &amp; Product Label Generator</h1>", f"<h1>{title}</h1>")
    page = page.replace('value="SKU-2026-001"', f'value="{code}"')
    page = page.replace('value="Handmade Soy Candle 8oz"', f'value="{label}"')
    page = page.replace('value="$18.00"', f'value="{price}"')
    page = page.replace(f'<option value="{fmt}">', f'<option value="{fmt}" selected>')

    links_html = '<div style="margin-top:24px;font-size:12px;line-height:1.8;color:#9aa3b2;"><strong>More Free Barcode Tools:</strong> '
    links_html += " · ".join([f'<a href="/templates/{s}.html" style="color:#38bdf8;text-decoration:none;">{t.replace("Free ","").replace(" Generator","")}</a>' for s, t, *_ in PRESETS])
    links_html += '</div>'
    page = page.replace("<!-- Future AdSense / Gumroad slot -->", links_html + "\n    <!-- Future AdSense / Gumroad slot -->")

    with open(f"templates/{slug}.html", "w", encoding="utf-8") as out:
        out.write(page)
    urls.append(f"{BASE_URL}/templates/{slug}.html")

sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
for u in urls:
    sitemap += f"  <url><loc>{u}</loc></url>\n"
sitemap += "</urlset>\n"

with open("sitemap.xml", "w", encoding="utf-8") as f:
    f.write(sitemap)
print(f"Generated {len(PRESETS)} barcode SEO pages.")
