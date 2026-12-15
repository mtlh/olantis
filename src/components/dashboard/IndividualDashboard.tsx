import type { ReactNode } from "react";
import { DashboardLevel } from "@/components/dashboard/shared/DashboardLevel";
import { StockDetail } from "@/components/StockDetail";
import type { Holding, Portfolio } from "@/lib/store";

type IndividualDashboardProps = {
  holding: Holding;
  portfolioId: string | null;
  portfolioType?: Portfolio["type"] | null;
  portfolioValue: number;
  portfolioName?: string;
  color: string;
  onBuy: () => void;
  onSell: () => void;
  onAddToPortfolio: () => void;
  onEdit: () => void;
  onDelete: () => void;
  children?: ReactNode;
};

export function IndividualDashboard({
  holding,
  portfolioId,
  portfolioType,
  portfolioValue,
  portfolioName,
  color,
  onBuy,
  onSell,
  onAddToPortfolio,
  onEdit,
  onDelete,
  children,
}: IndividualDashboardProps) {
  return (
    <DashboardLevel label={`${holding.symbol} holding`}>
      <StockDetail
        holding={holding}
        portfolioId={portfolioId}
        portfolioType={portfolioType}
        portfolioValue={portfolioValue}
        portfolioName={portfolioName}
        color={color}
        onBuy={onBuy}
        onSell={onSell}
        onAddToPortfolio={onAddToPortfolio}
        onEdit={onEdit}
        onDelete={onDelete}
      />
      {children}
    </DashboardLevel>
  );
}
