import { Router } from "express";
import { z } from "zod";
import { parse, positive, idempotencyKey } from "../manager/support.js";
import { listPurchases, submitPurchase, receivePurchase } from "./service.js";
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
    "Use a valid date",
  );
const id = z.number().int().positive().safe();
export const managerPurchases = Router();
managerPurchases.get("/", async (_req, res) =>
  res.json({ data: await listPurchases() }),
);
managerPurchases.post("/", async (req, res) => {
  const body = parse(
    z
      .object({
        warehouse_id: id,
        supplier_name: z.string().trim().min(1).max(160),
        expected_on: day.optional(),
        items: z
          .array(
            z
              .object({
                product_id: id,
                quantity: z.number().int().positive().max(1000000),
              })
              .strict(),
          )
          .min(1)
          .max(50)
          .refine(
            (items) =>
              new Set(items.map((i) => i.product_id)).size === items.length,
            "Use distinct products",
          ),
      })
      .strict(),
    req.body,
  );
  res.json({
    data: await submitPurchase(
      req.auth!,
      body,
      idempotencyKey(req.header("Idempotency-Key")),
    ),
  });
});
export const warehousePurchases = Router({ mergeParams: true });
warehousePurchases.get("/", async (req, res) =>
  res.json({
    data: await listPurchases(
      positive((req.params as Record<string, string>).warehouseId),
    ),
  }),
);
warehousePurchases.post(
  "/:purchaseId/items/:itemId/receive",
  async (req, res) => {
    const body = parse(
      z
        .object({
          quantity: z.number().int().positive().max(1000000),
          lot_code: z.string().trim().min(1).max(100),
          expires_on: day.optional(),
        })
        .strict(),
      req.body,
    );
    res.json({
      data: await receivePurchase(
        req.auth!,
        positive((req.params as Record<string, string>).warehouseId),
        positive(req.params.purchaseId),
        positive(req.params.itemId),
        body,
        idempotencyKey(req.header("Idempotency-Key")),
      ),
    });
  },
);
