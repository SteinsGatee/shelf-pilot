"""Build the Shelf Pilot book from UCI Online Retail using only Python's standard library."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from functools import lru_cache
import gzip
import io
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile

# Purpose-built reader for the single official workbook, not a general XLSX importer.
HEADINGS = ('InvoiceNo', 'StockCode', 'Description', 'Quantity', 'InvoiceDate', 'UnitPrice', 'Country')
COLUMNS = b'ABCDEFH'  # never expose the customer column

@lru_cache(None)
def excel_date(serial):
    minutes = int((Decimal(serial) * 1440).to_integral_value(rounding=ROUND_HALF_UP))
    stamp = datetime(1899, 12, 30) + timedelta(minutes=minutes)
    return stamp.date().isoformat(), stamp.strftime('%H:%M')

def rows(path):
    with ZipFile(path) as source, ZipFile(io.BytesIO(source.read('Online Retail.xlsx'))) as workbook:
        strings = [''.join(item.itertext()) for item in ET.fromstring(workbook.read('xl/sharedStrings.xml'))]
        # Limit the in-memory worksheet buffer. Split only at row boundaries.
        cell = re.compile(rb'<c r="([ABCDEFH])\d+"([^>]*)><v>([^<]*)</v>')
        rest = b''
        with workbook.open('xl/worksheets/sheet1.xml') as xml:
            first = True
            while True:
                block = xml.read(1048576)
                if not block:
                    break
                segment = (rest + block).split(b'</row>')
                rest = segment.pop()
                for row in segment:
                    cells = {col[0]: (strings[int(value)] if b't="s"' in attrs else value.decode())
                             for col, attrs, value in cell.findall(row)}
                    fields = tuple(cells.get(key, '') for key in COLUMNS)
                    if first:
                        if fields != HEADINGS:
                            raise ValueError('Unexpected workbook columns')
                        first = False
                    else:
                        yield fields


# These numeric codes are not physical SKUs, despite their format.
EXCLUDE = {
    'POST': 'service', 'C2': 'service', 'DOT': 'service', '23444': 'service',
    '23574': 'service', 'AMAZONFEE': 'service', 'BANK CHARGES': 'service', 'CRUK': 'service',
    'B': 'adjustment', 'M': 'adjustment', 'D': 'adjustment',
    '22016': 'nonProduct', '23702': 'nonProduct', 'S': 'nonProduct',
}
PRODUCT = re.compile(r'(?:[0-9]{5}[A-Z]{0,2}|DCGS(?:[0-9]{4}[A-Z]?|SBOY|SGIRL))')


@lru_cache(None)
def price_in_pence(value):
    # Strip Excel's binary representation noise before converting to pence.
    return int((Decimal(value) * 100).to_integral_value(rounding=ROUND_HALF_UP))


def exclude(invoice, sku, name, units, price, market):
    if not name:
        return 'missingName'
    if price < 0:
        return 'negativePrice'
    if price == 0:
        return 'zeroPrice'
    if sku in EXCLUDE:
        return EXCLUDE[sku]
    if not PRODUCT.fullmatch(sku):
        return 'nonProduct'
    if not market or not units or not re.fullmatch(r'C?[0-9]{6}', invoice):
        return 'invalid'
    if invoice.startswith('C') != (units < 0):
        return 'invalid'
    return None


def build(source):
    labels, markets = {}, {}
    by_day = defaultdict(list)
    bills = defaultdict(dict)
    excluded = Counter()
    latest = ('','')
    for n, (invoice, sku, label, quantity, stamp, unit_price, market) in enumerate(rows(source), 1):
        sku, name = sku.strip().upper(), ' '.join(label.split())
        units, price = int(quantity), price_in_pence(unit_price)
        reason = exclude(invoice, sku, name, units, price, market)
        if reason:
            excluded[reason] += 1
            continue
        date, clock = excel_date(stamp)
        latest = max(latest, (date, clock))
        pid, _ = labels.setdefault(sku, (len(labels), name))
        mid = markets.setdefault(market, len(markets))
        day_bills = bills[date]
        bid, first_market = day_bills.setdefault(invoice, (len(day_bills), mid))
        if mid != first_market:
            raise ValueError('Inconsistent market within an invoice')
        by_day[date].append([pid, bid, mid, units, units * price])

    days = [{'date': d, 'rows': by_day[d]} for d in sorted(by_day)]
    kept = sum(len(day['rows']) for day in days)
    if n != 541909 or kept + sum(excluded.values()) != n:
        raise ValueError('Expected all 541909 source rows of UCI Online Retail')
    if days[0]['date'] != '2010-12-01' or latest != ('2011-12-09', '12:50'):
        raise ValueError('Unexpected observation window')
    return {
        'version': 1, 'currency': 'GBP',
        'products': [{'id': sku, 'name': label} for sku, (_, label) in labels.items()],
        'markets': list(markets), 'days': days,
        'quality': {
            'source':'UCI Online Retail', 'rawRows':n, 'keptRows':kept,
            'excludedRows':n-kept, 'excluded':dict(sorted(excluded.items())),
            'firstDate':days[0]['date'], 'lastDate':latest[0], 'lastTime':latest[1],
            'lastCompleteDate':'2011-12-08', 'partialDates':[latest[0]],
        },
    }


def main():
    parser = argparse.ArgumentParser(description='Build Shelf Pilot data from the UCI Online Retail ZIP.')
    parser.add_argument('source', type=Path)
    args = parser.parse_args()
    book = build(args.source)
    path = Path(__file__).with_name('retail.pack')
    payload = json.dumps(book, ensure_ascii=False, separators=(',', ':')).encode()
    with path.open('wb') as out, gzip.GzipFile(filename='', mode='wb', fileobj=out, compresslevel=6, mtime=0) as gz:
        gz.write(payload)
    print(json.dumps(book['quality'], indent=2))
    print(len(book['products']), 'SKUs,', len(book['markets']), 'markets,', len(book['days']), 'days,', path.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
