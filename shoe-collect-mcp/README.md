# shoe-collect-mcp — ერთი გაერთიანებული სისტემა

Paris Style-ის შიდა ფეხსაცმლის საიტისთვის (`p-exsac-melebis-shida-saiti-parizidan`).
სამი ადრინდელი ნაწილი ერთ MCP სერვერშია გაერთიანებული:

| ადრე | ახლა |
|---|---|
| კოლექციის ავტომატიზაცია (აგენტები) | `scrape_product`, `crawl_listing`, `map_site` |
| `shoe-monitor-mcp` (2 დღეში შემოწმება) | `check_product`, `check_batch`, `due_models` |
| `shoe-photo-mcp` (ფოტო) | `get_product_photo`, `analyse_photo_colour` |

ძველი საქაღალდეები რჩება როგორც ისტორია; ახალი სამუშაო ამ სერვერით კეთდება.

## რას იღებს ერთი მოდელიდან

სახელი, ბრენდი, მაღაზია, SKU, კატეგორია, ფასი €, ძველი ფასი, ფასდაკლება %,
მარაგი, ზომები EU (38.5-ით), ქუსლი სმ, მასალები, **ფერი ფოტოდან თეთრი
ფონის იგნორირებით** (წითელი აღარ ერევა შავს), ყველა ფოტო წყაროთი,
აღწერა, canonical URL, თითოეული ველის provenance, ხარისხის ქულა.

## როგორ მუშაობს (Firecrawl / Zyte / Playwright პატერნები, გასაღებების გარეშე)

- **scrape** (Firecrawl): ერთი გვერდი → სტრუქტურირებული ჩანაწერი,
  `structuredContent` + ტექსტი.
- **map** (Firecrawl): robots.txt + sitemap.xml-დან URL-ების აღმოჩენა
  გვერდების მოცოცვის გარეშე.
- **crawl** (Firecrawl): listing-ის პაგინაცია (`rel=next` / `?page=`),
  მყარი ლიმიტებით (`max_pages`, `max_items`).
- **structured extraction** (Zyte): ჯერ JSON-LD (ყველა ბლოკი, `@graph`,
  `@type` სიები, ვარიანტები), მერე microdata, OpenGraph, hydration JSON,
  ბოლოს ხილული ტექსტის ევრისტიკა FR/EN. სტრუქტურირებული ფასი
  მოწმდება ხილულ ფასთან; შეუსაბამობისას ხილული იგებს და ფიქსირდება.
- **JS-გვერდები** (Playwright-ის პატიოსნება): SPA-გარსი ამოიცნობა და
  ბრუნდება `needs_browser_agent` — არ ვიგონებთ მონაცემებს და არ ვუვლით
  გვერდს ბლოკებს.

## წესები

- robots.txt დაცულია; მაქს. 1 მოთხოვნა/წმ ერთ ჰოსტზე; პატიოსანი UA.
- 429 = ამ ჰოსტზე მყარი გაჩერება ამ გაშვებაში.
- login / CAPTCHA / paywall bypass არა, პროქსების როტაცია არა,
  ფასიანი გასაღებები არა.
- `blocked` არასდროს ნიშნავს „წაშლილია“ — ასეთი მოდელი ბრაუზერ-აგენტს მიდის.
  `removed` მხოლოდ 404/410/Discontinued-ზე.
- ფასდაკლების გაქრობა (`discount_lost`) ფიქსირდება, ავტომატურად არ იშლება —
  ნათია წყვეტს.
- მოდელის ნომერი მუდმივია: განახლება/დუბლირების შერწყმა ნომერს არ ცვლის.
- ფოტოს ფერი იგებს მაღაზიის ტექსტს, როცა არ ემთხვევა.

## Tools (11)

`scrape_product {url, analyse_photo?, store?}` ·
`crawl_listing {url, max_pages?, max_items?, extract?, analyse_photo?, store?}` ·
`map_site {url, keyword?, limit?}` ·
`get_product_photo {url, analyse_colour?}` ·
`analyse_photo_colour {image_url}` ·
`validate_product {record}` ·
`dedupe_products {items}` ·
`check_product {url, previous?, analyse_photo?}` ·
`check_batch {items, force?, limit?, interval_days=2}` ·
`due_models {items, interval_days=2}` ·
`schema {}`

## გაშვება

```bash
python3 server.py          # MCP stdio JSON-RPC
python3 test_collect.py    # 42 ოფლაინ ტესტი
python3 cli.py scrape "<product_url>" --photo
python3 cli.py map "https://store.example.fr"
python3 cli.py crawl "<listing_url>" --pages 5 --items 100 --extract
```

დამოკიდებულება: მხოლოდ Pillow (ფოტოს ფერისთვის); დანარჩენი სტანდარტული ბიბლიოთეკა.

## ფოტოს fallback-ები (2027-01-01)

გვერდი თუ ბლოკავს (Cloudflare 403), `get_product_photo` ცდის:
Coach Scene7 (`style_colour_a0`, frp-დან), Shopify `.js`,
image-sitemap (robots → product sitemap `<image:loc>`, SKU-ით).
Clarks Scene7 placeholder-ია („IMAGE COMING SOON“, md5-ით იფილტრება).
Bobbies/Clarks/Calvin Klein/Havaianas(ძველი PT)/Besson/Lacoste
პირდაპირ ვერ იღება — ბრაუზერ-აგენტი სჭირდება, bypass არა.
