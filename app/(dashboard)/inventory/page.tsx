"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import type { InventoryItem } from "@/types/hms";
import { GrnModal } from "@/components/inventory/GrnModal";
import { StockAdjustmentModal } from "@/components/inventory/StockAdjustmentModal";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { formatCurrencyINR } from "@/utils/formatting";
import {
  Boxes,
  Building2,
  Glasses,
  Loader2,
  PackageCheck,
  PackagePlus,
  PackageX,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";

type StockFilter = "all" | "in_stock" | "out_of_stock" | "low_stock";

function formatCategoryLabel(category: InventoryItem["category"]): string {
  switch (category) {
    case "frame":
      return "Frame";
    case "sunglass":
      return "Sunglass";
    case "lens":
      return "Lens";
    case "contact_lens":
      return "Contact Lens";
    case "accessory":
      return "Accessory";
    case "software":
      return "Therapy Software";
    default:
      return category;
  }
}

export default function InventoryPage() {
  const { activeBranch, activeBranchId, isAllBranches } = useActiveBranch();

  const [refreshTick, setRefreshTick] = useState(0);
  const currentKey = `${activeBranchId ?? "ALL"}:${refreshTick}`;
  const [loadedState, setLoadedState] = useState<{
    branchKey: string;
    items: InventoryItem[];
    errorMsg: string | null;
  }>({
    branchKey: "",
    items: [],
    errorMsg: null,
  });

  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");

  const [grnModalOpen, setGrnModalOpen] = useState(false);
  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);

  useEvaPageBridge("inventory-page", {
    pageLabel: "Optical Stock",
    activeBranchId: activeBranchId ?? null,
    moduleState: {
      searchTerm,
      categoryFilter,
      stockFilter,
    },
    onInventoryControl: (payload) => {
      if (payload.searchTerm !== undefined) setSearchTerm(payload.searchTerm);
      if (payload.categoryFilter) setCategoryFilter(payload.categoryFilter);
      if (payload.stockFilter) setStockFilter(payload.stockFilter as StockFilter);
      if (payload.openGrn) setGrnModalOpen(true);
      return true;
    },
  });

  const loading = loadedState.branchKey !== currentKey;
  const items = loadedState.items;
  const errorMsg = loadedState.errorMsg;

  const triggerRefresh = () => setRefreshTick((t) => t + 1);

  useEffect(() => {
    let cancelled = false;
    const branchQuery = activeBranchId ?? "ALL";

    fetch(`/api/crm/inventory?branchId=${encodeURIComponent(branchQuery)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const json = (await response.json()) as {
          success?: boolean;
          items?: InventoryItem[];
          error?: string;
        };
        return { ok: response.ok, json };
      })
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json.success) {
          setLoadedState({
            branchKey: currentKey,
            items: [],
            errorMsg: json.error || "Unable to load store optical inventory.",
          });
          return;
        }
        setLoadedState({
          branchKey: currentKey,
          items: json.items ?? [],
          errorMsg: null,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setLoadedState({
          branchKey: currentKey,
          items: [],
          errorMsg: "Network error while loading store optical inventory.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [activeBranchId, currentKey]);

  const filteredItems = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) {
        return false;
      }

      if (stockFilter === "in_stock" && item.quantityInStock <= 0) return false;
      if (stockFilter === "out_of_stock" && item.quantityInStock > 0) return false;
      if (
        stockFilter === "low_stock" &&
        (item.quantityInStock <= 0 || item.quantityInStock > item.reorderLevel)
      ) {
        return false;
      }

      if (!query) return true;

      const haystack = [
        item.name,
        item.sku,
        item.batchNumber,
        item.genericName ?? "",
        item.manufacturer ?? "",
        item.rackLocation ?? "",
        item.branchName ?? "",
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(query);
    });
  }, [items, searchTerm, categoryFilter, stockFilter]);

  const stats = useMemo(() => {
    let totalUnits = 0;
    let inStockCount = 0;
    let outOfStockCount = 0;
    let totalRetailValue = 0;

    for (const item of items) {
      if (item.quantityInStock > 0) {
        inStockCount += 1;
        totalUnits += item.quantityInStock;
        totalRetailValue += item.quantityInStock * item.sellingPrice;
      } else {
        outOfStockCount += 1;
      }
    }

    return {
      totalSkus: items.length,
      totalUnits,
      inStockCount,
      outOfStockCount,
      totalRetailValue,
    };
  }, [items]);

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Optical Stock &amp; Frame Inventory
            </h1>
            <Badge
              variant="outline"
              className="bg-blue-50 text-[#2563EB] border-blue-200 font-medium text-xs"
            >
              <Building2 className="h-3 w-3 mr-1" />
              {isAllBranches
                ? "All Centres"
                : activeBranch?.name ?? "Store Scope"}
            </Badge>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Branch-isolated optical frames, sunglasses, stock units, and GRN audit trail.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={triggerRefresh}
            disabled={loading}
            className="h-8 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setGrnModalOpen(true)}
            className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700"
          >
            <PackagePlus className="h-3.5 w-3.5 mr-1.5" />
            Receive Optical GRN
          </Button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5 border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Catalog Line Items</span>
            <Glasses className="h-4 w-4 text-[#2563EB]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900">{stats.totalSkus}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isAllBranches ? "Across all stores" : activeBranch?.branchCode ?? "Selected store"}
          </p>
        </Card>

        <Card className="p-3.5 border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Available Stock Units</span>
            <PackageCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700">{stats.totalUnits}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Across {stats.inStockCount} in-stock entries
          </p>
        </Card>

        <Card className="p-3.5 border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Sold / Out of Stock</span>
            <PackageX className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-rose-600">
            {stats.outOfStockCount}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Items currently at 0 qty
          </p>
        </Card>

        <Card className="p-3.5 border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Available Stock Value</span>
            <Boxes className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900">
            {formatCurrencyINR(stats.totalRetailValue)}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Sum of in-stock MRP / unit price
          </p>
        </Card>
      </div>

      {/* Filters & Search Bar */}
      <Card className="p-3 border-slate-200 bg-white">
        <div className="flex flex-col md:flex-row gap-2.5 md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search brand, frame code, SKU, vendor, or remark..."
              className="pl-8 h-8 text-xs bg-slate-50 border-slate-200"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
              aria-label="Filter by optical category"
            >
              <option value="all">All Categories</option>
              <option value="frame">Frames</option>
              <option value="sunglass">Sunglasses</option>
              <option value="lens">Lenses</option>
              <option value="contact_lens">Contact Lenses</option>
              <option value="accessory">Accessories</option>
              <option value="software">Therapy Software</option>
            </select>

            <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {(
                [
                  { key: "all", label: "All" },
                  { key: "in_stock", label: "In Stock" },
                  { key: "out_of_stock", label: "Out / Sold" },
                  { key: "low_stock", label: "Low" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStockFilter(tab.key)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                    stockFilter === tab.key
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Inventory Table */}
      <Card className="border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-14 text-xs text-slate-500 gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
            Loading optical stock for {activeBranch?.name ?? "All Centres"}...
          </div>
        ) : errorMsg ? (
          <div className="py-12 text-center text-xs text-rose-600 px-4">{errorMsg}</div>
        ) : filteredItems.length === 0 ? (
          <div className="py-14 text-center space-y-1 px-4">
            <p className="text-sm font-semibold text-slate-700">
              No optical stock items found
            </p>
            <p className="text-xs text-slate-500">
              {items.length === 0
                ? `No optical stock has been added to ${
                    activeBranch?.name ?? "this store"
                  } yet.`
                : "Try adjusting your search query or filters."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80">
                  <TableHead className="text-[11px] font-semibold text-slate-600">
                    SKU
                  </TableHead>
                  {isAllBranches ? (
                    <TableHead className="text-[11px] font-semibold text-slate-600">
                      Store
                    </TableHead>
                  ) : null}
                  <TableHead className="text-[11px] font-semibold text-slate-600">
                    Brand / Item &amp; Remark
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold text-slate-600">
                    Category
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold text-slate-600">
                    Frame / Batch Code
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold text-slate-600">
                    Vendor &amp; Location
                  </TableHead>
                  <TableHead className="text-right text-[11px] font-semibold text-slate-600">
                    Stock Qty
                  </TableHead>
                  <TableHead className="text-right text-[11px] font-semibold text-slate-600">
                    Price / Cost
                  </TableHead>
                  <TableHead className="text-center text-[11px] font-semibold text-slate-600">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredItems.map((item) => {
                  const isOutOfStock = item.quantityInStock <= 0;
                  const isLowStock =
                    !isOutOfStock && item.quantityInStock <= item.reorderLevel;

                  return (
                    <TableRow key={item.id} className="hover:bg-slate-50/60">
                      <TableCell className="font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {item.sku}
                      </TableCell>
                      {isAllBranches ? (
                        <TableCell className="whitespace-nowrap">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-medium bg-slate-50 text-slate-700 border-slate-200"
                          >
                            {item.branchCode || item.branchName}
                          </Badge>
                        </TableCell>
                      ) : null}
                      <TableCell className="min-w-[200px]">
                        <div className="font-semibold text-xs text-slate-900">
                          {item.name}
                        </div>
                        {item.genericName ? (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {item.genericName}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-medium ${
                            item.category === "sunglass"
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : "bg-blue-50 text-[#2563EB] border-blue-200"
                          }`}
                        >
                          {formatCategoryLabel(item.category)}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-800 whitespace-nowrap">
                        {item.batchNumber}
                      </TableCell>
                      <TableCell className="min-w-[150px]">
                        <div className="text-xs text-slate-700">
                          {item.manufacturer || "—"}
                        </div>
                        {item.rackLocation ? (
                          <div className="text-[10px] text-slate-400">
                            {item.rackLocation}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {isOutOfStock ? (
                          <Badge className="bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-50 text-[11px] font-semibold">
                            0 (Out / Sold)
                          </Badge>
                        ) : isLowStock ? (
                          <Badge className="bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-50 text-[11px] font-semibold">
                            {item.quantityInStock} unit{item.quantityInStock === 1 ? "" : "s"}
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-[11px] font-semibold">
                            {item.quantityInStock} units
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="text-xs font-bold text-slate-900">
                          {formatCurrencyINR(item.sellingPrice)}
                        </div>
                        {item.purchasePrice > 0 &&
                        item.purchasePrice !== item.sellingPrice ? (
                          <div className="text-[10px] text-slate-400">
                            Cost: {formatCurrencyINR(item.purchasePrice)}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-center whitespace-nowrap">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setAdjustItem(item)}
                          className="h-7 px-2 text-xs text-slate-600 hover:text-[#2563EB]"
                        >
                          <SlidersHorizontal className="h-3 w-3 mr-1" />
                          Adjust
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {!loading && filteredItems.length > 0 ? (
          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/50 text-[11px] text-slate-500 flex items-center justify-between">
            <span>
              Showing <strong>{filteredItems.length}</strong> of{" "}
              <strong>{items.length}</strong> optical stock entries
            </span>
            <span>
              Store scope:{" "}
              <strong>
                {isAllBranches ? "All Centres" : activeBranch?.name ?? "Store"}
              </strong>
            </span>
          </div>
        ) : null}
      </Card>

      <GrnModal
        open={grnModalOpen}
        onOpenChange={setGrnModalOpen}
        onSuccess={triggerRefresh}
      />

      <StockAdjustmentModal
        open={Boolean(adjustItem)}
        onOpenChange={(open) => {
          if (!open) setAdjustItem(null);
        }}
        selectedItem={adjustItem}
        onSuccess={triggerRefresh}
      />
    </div>
  );
}
