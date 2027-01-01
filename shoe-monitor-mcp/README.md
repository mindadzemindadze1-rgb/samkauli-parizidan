# shoe-monitor-mcp

შიდა ფეხსაცმლის საიტის (`p-exsac-melebis-shida-saiti-parizidan`) მოდელების
მონიტორინგი: **ყოველ 2 დღეში** თითოეული მოდელის პროდუქტის გვერდი მოწმდება —
კიდევ დევს თუ არა, ფასდაკლება აქვს თუ არა, ფასი შეიცვალა თუ არა,
გაყიდულია (sold out) თუ აღებულია (removed).

`shoe-photo-mcp`-ის წყვილია: ის ფოტოებს იღებს, ეს — ფასს/ხელმისაწვდომობას.

## მეთოდები (ლეგიტიმური, bypass-ის გარეშე)
ერთი პატიოსანი User-Agent-ით GET, მერე იკითხება მხოლოდ ის, რასაც გვერდი
თავად აქვეყნებს:
1. JSON-LD `Product`/`Offer` — `price`, `priceCurrency`, `availability`, `sku`
2. OpenGraph/product meta — `product:price:amount`, `product:availability`
3. ჩაშენებული JSON ფასის ველები (`currentPrice`, `oldPrice`, …)
4. ხილული ძველი ფასი (`<del>/<s>`) და ფასდაკლების ნიშანი (`-50%`)
5. ხილული ტექსტი: „rupture de stock“, „épuisé“, „indisponible“, „sold out“…

წესები: login/paywall bypass არა, CAPTCHA არა, პროქსების როტაცია არა,
1 მოთხოვნა/წმ ერთ ჰოსტზე, თანმიმდევრული (არა პარალელური) შემოწმება.

## მდგომარეობები (`state`) — მთავარი წესი: ბლოკი ≠ წაშლა
| state | როდის | `suggested_action` |
|---|---|---|
| `listed` | გვერდი ცოცხალია, ფასი იკითხება | `keep` / `update` (თუ ცვლილებაა) |
| `sold_out` | `OutOfStock` ან „rupture de stock“ | `mark_sold_out` |
| `removed` | HTTP 404/410 ან `Discontinued` | `remove_or_mark_removed` |
| `blocked` | 401/403/429, CAPTCHA, კავშირის გაწყვეტა | `needs_browser_agent` |
| `possibly_removed` | გადამისამართება კატეგორიაზე + არაფერი იკითხება | `needs_browser_agent` |
| `unknown` / `unreachable` | JS-only გვერდი / 5xx | `needs_browser_agent` / `retry_next_cycle` |

`blocked`/`possibly_removed`/`unknown` მოდელი **არასდროს იშლება** ამ
შემოწმების საფუძველზე — ის ბრაუზერ-აგენტს გადაეცემა დასადასტურებლად.

ცვლილებები (`changes`): `price_up`, `price_down`, `discount_lost`,
`discount_gained`, `discount_changed`, `sold_out`, `back_in_stock`, `removed`.

## გამოყენება
```bash
# ერთი მოდელი (previous = კატალოგის ჩანაწერი, სურვილისამებრ)
python3 check_product.py "<product_url>" '{"number":123,"price_eur":160,"old_price_eur":325,"discount_percent":51}'

# ყველა ვადაგასული მოდელი ფაილიდან [{number,url,price_eur,...,last_checked_at}]
python3 check_product.py --batch models.json          # მხოლოდ ვადაგასულები
python3 check_product.py --batch models.json --force  # ყველა

# MCP (stdio JSON-RPC)
python3 server.py
```
MCP tools:
- `check_product {url, previous?}` → ერთი მოდელის სრული შედეგი
  (`state`, `price`, `old_price`, `discount_percent`, `has_discount`,
  `availability`, `changes`, `suggested_action`, `checked_at`, `next_check_at`)
- `check_batch {items, force?, limit?, interval_days=2}` → მხოლოდ
  ვადაგასულები მოწმდება; აბრუნებს `summary_by_state`, `changed` და
  `artifact_updates`-ს საიტზე გამოსაყენებლად
- `due_models {items, interval_days=2}` → ვის უწევს შემოწმება (ქსელის გარეშე)

ტესტები (ოფლაინ, ქსელის გარეშე): `python3 test_monitor.py`

## საიტის ავტომატიზაციასთან ინტეგრაცია
დეტალურად: [INTEGRATION.md](INTEGRATION.md). მოკლედ: საიტის 2-დღიანი
განრიგი იღებს კატალოგს ნომრებით, `due_models`-ით არჩევს ვადაგასულებს,
`check_batch`-ით ამოწმებს და `artifact_updates`-ს იყენებს — ფასი/ფასდაკლება
ახლდება, გაყიდული ინიშნება, აღებული იშლება/ინიშნება, **ნომერი არ იცვლება**,
`blocked` ბრაუზერ-აგენტს მიდის. ყოველი შემოწმების შემდეგ იწერება
`last_checked_at` და `next_check_at = +2 დღე`.
