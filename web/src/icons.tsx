import {
  Bed, Building2, Droplets, Flame, Home, Lamp, Laptop, Microwave, Package, Receipt, Refrigerator, Sofa, Tv,
  WashingMachine, Wifi, Wrench, Zap, type LucideIcon,
} from 'lucide-react';

export const CHARGE_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  package: { icon: Package, label: 'Pacote' },
  refrigerator: { icon: Refrigerator, label: 'Geladeira' },
  microwave: { icon: Microwave, label: 'Micro-ondas' },
  'washing-machine': { icon: WashingMachine, label: 'Máquina de lavar' },
  tv: { icon: Tv, label: 'TV' },
  sofa: { icon: Sofa, label: 'Sofá' },
  bed: { icon: Bed, label: 'Cama' },
  lamp: { icon: Lamp, label: 'Luminária' },
  laptop: { icon: Laptop, label: 'Eletrônico' },
  wrench: { icon: Wrench, label: 'Ferramenta' },
  receipt: { icon: Receipt, label: 'Conta' },
  home: { icon: Home, label: 'Aluguel' },
  building: { icon: Building2, label: 'Condomínio' },
  zap: { icon: Zap, label: 'Luz' },
  droplets: { icon: Droplets, label: 'Água' },
  flame: { icon: Flame, label: 'Gás' },
  wifi: { icon: Wifi, label: 'Internet' },
};

export const PURCHASE_ICONS = ['package', 'refrigerator', 'microwave', 'washing-machine', 'tv', 'sofa', 'bed', 'lamp', 'laptop', 'wrench'];
export const BILL_ICONS = ['home', 'building', 'zap', 'droplets', 'flame', 'wifi', 'receipt'];

export function ChargeIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Icon = (CHARGE_ICONS[name] ?? CHARGE_ICONS.package!).icon;
  return <Icon size={size} strokeWidth={1.5} />;
}
