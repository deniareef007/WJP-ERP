import { useMemo } from 'react';
import { Boxes, FileCheck2, ShoppingBag, Wallet } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ModuleKey } from '../types/erp';
import { formatIDR, matchesPeriod } from '../utils/formatters';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import { computeAutoPoStatus } from '../utils/poStatus';
import { KpiCard } from './KpiCard';

interface DashboardViewProps {
  onNavigate: (module: ModuleKey) => void;
}

export function DashboardView(_props: DashboardViewProps) {
  const {
    items,
    orders,
    customerPos,
    deliveryOrders,
    transactions,
    purchasingOrders,
    itemsById,
    posById,
    dataLoading,
    selectedMonth,
    selectedYear,
  } = useErp();

  const summary = useMemo(() => {
    // 1. Penjualan: dilihat dari barang terkirim (Delivery Order shipped / delivered)
    const deliveredOrders = deliveryOrders.filter(
      (d) =>
        (d.status === 'shipped' || d.status === 'delivered') &&
        matchesPeriod(d.shipDate || d.createdAt, selectedMonth, selectedYear)
    );

    const totalPenjualan = deliveredOrders.reduce((sum, d) => {
      const po = d.poId ? posById[d.poId] : undefined;
      let unitPrice = 0;

      if (po) {
        if (d.poItemIndex !== undefined && po.items[d.poItemIndex]) {
          unitPrice = Number(po.items[d.poItemIndex].price) || 0;
        } else {
          const matchedRow = po.items.find((row) => row.itemId && row.itemId === d.itemId);
          if (matchedRow) {
            unitPrice = Number(matchedRow.price) || 0;
          } else {
            const totalPoQty = po.items.reduce((q, row) => q + (Number(row.qty) || 0), 0);
            if (totalPoQty > 0 && po.totalAmount > 0) {
              unitPrice = po.totalAmount / totalPoQty;
            }
          }
        }
      }

      if (unitPrice <= 0 && d.itemId && itemsById[d.itemId]) {
        unitPrice = Number(itemsById[d.itemId].sellingPrice) || 0;
      }

      return sum + (Number(d.qty) || 0) * unitPrice;
    }, 0);

    // 2. Total SO (Nominal SO Total) & 3. Total Piutang (Sisa pembayaran nominal SO - DP)
    const activeSalesOrders = customerPos.filter(
      (po) =>
        !po.returnedToPenawaran &&
        computePenawaranStatus(po).eligibleForSalesOrder &&
        matchesPeriod(po.poDate || po.createdAt, selectedMonth, selectedYear)
    );

    const totalSo = activeSalesOrders.reduce(
      (sum, po) => sum + (Number(po.totalAmount) || 0),
      0
    );

    const totalPiutang = activeSalesOrders.reduce((sum, po) => {
      const autoStatus = computeAutoPoStatus(
        po,
        deliveryOrders,
        transactions,
        purchasingOrders,
        orders
      );
      return sum + autoStatus.remainingPaymentAmount;
    }, 0);

    // 4. Total Stock Gudang (Valuasi total stok gudang)
    const totalStockGudang = items.reduce(
      (sum, item) => sum + (Number(item.currentStock) || 0) * (Number(item.unitCost) || 0),
      0
    );

    return {
      totalPenjualan,
      totalSo,
      totalPiutang,
      totalStockGudang,
    };
  }, [
    items,
    orders,
    customerPos,
    deliveryOrders,
    transactions,
    purchasingOrders,
    itemsById,
    posById,
    selectedMonth,
    selectedYear,
  ]);

  if (dataLoading) {
    return (
      <div className="space-y-6 font-penawaran">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="bg-slate-100 border border-slate-200 rounded-xl h-[58px] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 font-penawaran">
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard
          label="Penjualan"
          value={formatIDR(summary.totalPenjualan)}
          tone="emerald"
          icon={<ShoppingBag className="w-4 h-4" />}
        />
        <KpiCard
          label="Total SO"
          value={formatIDR(summary.totalSo)}
          tone="indigo"
          icon={<FileCheck2 className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Piutang"
          value={formatIDR(summary.totalPiutang)}
          tone="rose"
          icon={<Wallet className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Stock Gudang"
          value={formatIDR(summary.totalStockGudang)}
          tone="amber"
          icon={<Boxes className="w-4 h-4" />}
        />
      </section>
    </div>
  );
}
