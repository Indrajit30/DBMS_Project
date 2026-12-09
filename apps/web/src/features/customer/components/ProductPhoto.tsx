import { useState } from "react";
import type { Product } from "../fixtures/catalog";
import ProductArt from "./ProductArt";
import { productImage } from "../product-media";
export default function ProductPhoto({
  product,
  large = false,
}: {
  product: Product;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const src = productImage(product.name);
  if (!src || failed) return <ProductArt product={product} large={large} />;
  return (
    <div className={`product-photo ${large ? "large" : ""}`}>
      <img
        src={src}
        alt={`${product.name} — illustrative product photograph`}
        loading={large ? "eager" : "lazy"}
        decoding="async"
        onError={() => setFailed(true)}
      />
    </div>
  );
}
