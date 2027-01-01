# კვლევა — არსებული MCP / scraping პრაქტიკა და რა ავიღეთ

თარიღი: 2027-01-01. ფასიანი გასაღებები არ გამოიყენება; პატერნებია აღებული,
არა კოდი და არა სერვისები.

## წყაროები

- Structured data extraction პრაქტიკა — https://skillmd.com/skills/manypicom/structured-data-extraction
  JSON-LD პირველად; ყველა ბლოკი; `@graph`; `@type` შეიძლება სია იყოს;
  ერთი გაფუჭებული ბლოკი გვერდს არ კლავს; სტრუქტურირებული მონაცემი
  მოწმდება ხილულ გვერდთან, კომერციულ ფასზე ხილული იგებს; sitemap
  მოცოცვაზე უკეთესია.
- MCP scraping tools-ში structuredContent — https://finedata.ai/blog/mcp-structured-content-scraping-tools/
  ტექსტთან ერთად ტიპიზებული JSON; ფასი რიცხვია და არა სტრიქონი;
  availability enum-ია `unknown`-ით; სქემა წინასწარ იწერება.
- MCP server design patterns — https://caitech.eu/en/articles/mcp-server-design-patterns/
  tool-ის სახელი ინსტრუქციაა (ზმნა-ობიექტი); პაგინაცია მეტამონაცემებით;
  rate limiting სესიის დონეზე, არა მერე დასამატებელი.
- Production MCP servers — https://www.technologyonthe.net/2026/10/building-production-mcp-servers-in.html
  მკაცრი input სქემები (`additionalProperties: false`, enum, ლიმიტები);
  გამოსავალი პატარა და სტრუქტურირებული; პაგინაცია cursor/ლიმიტით.
- Web scraping lead data — https://skillmd.com/skills/manypicom/web-scraping-lead-data
  `source_url` + `extracted_at` სავალდებულოა; optional ველები nullable-ა;
  robots.txt, რეალური UA, 1–2 მოთხოვნა/წმ მაქს., 429-ზე backoff/გაჩერება,
  ქეში; ველების ვალიდაცია (ნავიგაციის/cookie ტექსტი არ უნდა მოხვდეს).

## Firecrawl / Playwright / Zyte პატერნები (გასაღებების გარეშე)

- **Firecrawl**: სამი ზედაპირი — `scrape` (ერთი გვერდი → სტრუქტურა),
  `map` (sitemap-დან URL-ები), `crawl` (შეზღუდული მოცოცვა ლიმიტებით).
  ჩვენთან: `scrape_product` / `map_site` / `crawl_listing`.
- **Zyte**: სქემა-პირველი structured extraction, ველის provenance,
  ხარისხის შეფასება. ჩვენთან: `provenance`, `quality.score/issues/verdict`,
  ფასის ჯვარედინი შემოწმება.
- **Playwright**: JS-რენდერის პატიოსანი დამუშავება. ჩვენ ბრაუზერს არ
  ვრთავთ და ბლოკს გვერდს არ ვუვლით: SPA-გარსი ამოიცნობა
  (`js_signals`) და ბრუნდება `needs_browser_agent`, სადაც საიტის
  ბრაუზერ-აგენტი მუშაობს.

## რაც განზრახ არ არის

CAPTCHA/login/paywall bypass, პროქსების როტაცია, UA-ს გაყალბება,
ფასიანი API გასაღებები, robots.txt-ის იგნორირება.
