"""Small reproducible history checks; no database writes."""
import argparse
import csv
import gzip
import tempfile
import unittest
from pathlib import Path
from datetime import datetime, timedelta
from generate import create_spool, TABLE_COLUMNS, PRODUCT_CATEGORY_BY_TYPE, PRODUCT_CATEGORIES

class HistoryTests(unittest.TestCase):
    def test_recent_orders_and_no_future_or_pre_receipt_fulfillment(self):
        at = datetime.fromisoformat('2026-12-04T23:59:59+00:00')
        args = argparse.Namespace(seed=20261022, as_of=at.isoformat(), customers=200,
                                  products=20, orders=2000, order_items=5000,
                                  transfers=10, alerts=0, recalls=0)
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            counts=create_spool(args,root)
            self.assertEqual(counts['order_items'],5000)
            def rows(table):
                with gzip.open(root/f'{table}.csv.gz','rt',newline='') as stream:
                    return [dict(zip(TABLE_COLUMNS[table],row)) for row in csv.reader(stream)]
            orders=rows('orders')
            newest=max(datetime.fromisoformat(o['placed_at']) for o in orders)
            self.assertGreater(newest,at-timedelta(days=7))
            lots={l['lot_id']:datetime.fromisoformat(l['received_at']) for l in rows('lots')}
            for allocation in rows('allocations'):
                self.assertLessEqual(lots[allocation['lot_id']],datetime.fromisoformat(allocation['created_at']))
            for table,column in [('orders','placed_at'),('shipments','delivered_at'),
                                 ('returns','received_at'),('return_inspections','inspected_at'),
                                 ('stock_movements','occurred_at')]:
                for row in rows(table):
                    self.assertLessEqual(datetime.fromisoformat(row[column]),at,(table,column,row[column]))
            self.assertEqual(len(rows('warehouses')),3)
            catalog=rows('products')
            self.assertEqual(set(p['category'] for p in catalog),set(PRODUCT_CATEGORIES))
            for p in catalog:
                family=p['name'].removeprefix('Synthetic ').rsplit(' ',1)[0]
                self.assertEqual(p['category'],PRODUCT_CATEGORY_BY_TYPE[family])

if __name__=='__main__': unittest.main()
