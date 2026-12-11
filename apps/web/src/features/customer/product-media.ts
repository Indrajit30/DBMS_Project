export const categoryLabels: Record<string, string> = {
  input: "Mice & keyboards",
  connectivity: "Cables & hubs",
  workspace: "Desk & workspace",
  audio: "Audio",
  power: "Power & charging",
  storage: "Storage",
  accessories: "Accessories",
};
const media = [
  ["mouse pad", "pad"],
  ["wireless mouse", "mouse"],
  ["keyboard", "keyboard"],
  ["usb-c hub", "hub"],
  ["laptop stand", "stand"],
  ["webcam", "webcam"],
  ["headphones", "headphones"],
  ["charging dock", "dock"],
  ["usb-c cable", "cable"],
  ["portable ssd", "ssd"],
  ["monitor light", "light"],
  ["speaker", "speaker"],
  ["travel adapter", "adapter"],
  ["travel charger", "charger"],
  ["phone stand", "phone-stand"],
  ["power bank", "power-bank"],
] as const;
export function productImage(name: string) {
  const match = media.find(([pattern]) => name.toLowerCase().includes(pattern));
  return match ? `/images/products/${match[1]}.webp` : null;
}
export const displayProductName = (name: string) =>
  name.replace(/^Synthetic\s+/, "");
