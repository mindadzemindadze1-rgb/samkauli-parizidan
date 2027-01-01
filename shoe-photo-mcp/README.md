# shoe-photo-mcp
შიდა ფეხსაცმლის საიტისთვის (p-exsac-melebis-shida-saiti-parizidan) ფოტოების ავტომატური წამოღება, ხელით შესვლის გარეშე.

## მეთოდები (ლეგიტიმური)
1. `og:image` / `twitter:image` / `image_src`
2. JSON-LD `Product.image`
3. ჩაშენებული JSON (`__NEXT_DATA__` ტიპის) image URL-ები
4. `<img srcset/data-src>`
5. თუ საიტი სერვერს ბლოკავს (403/CAPTCHA) — არ ვუვლით გვერდს; ასეთზე მუშაობს ბრაუზერ-აგენტი + `saveproductimage`.

წესები: login/paywall bypass არა, CAPTCHA არა, 1 მოთხოვნა/წმ ერთ ჰოსტზე, პატიოსანი User-Agent.

## გამოყენება
CLI: `python3 fetch_photo.py "<product_url>" cache/photo.jpg`
MCP: `python3 server.py` — tool `get_product_photo {url, download_to?}` (stdio JSON-RPC)

შემდეგ ფაილი აიტვირთება საიტზე `saveproductimage {url, image:{$file:path}}`-ით.
