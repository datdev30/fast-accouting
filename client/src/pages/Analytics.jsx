import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { getDebtReport } from '../services/api';
import AnalyticsDashboard from '../components/AnalyticsDashboard';
import ReportFreshness from '../components/ReportFreshness';
import LoadingSkeleton from '../components/LoadingSkeleton';
import { ErrorStates } from '../components/ErrorState';

export default function Analytics() {
    const query = useQuery({
        queryKey: ['debt-report'],
        queryFn: getDebtReport,
        retry: 1
    });
    const { data: report, isLoading, error, refetch } = query;

    if (error && !report) return (
        <div className="reports-page px-1 pb-8 sm:px-0">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
                <ErrorStates.Network
                    error={error}
                    onRetry={refetch}
                    showDetails={true}
                />
            </div>
        </div>
    );

    if (isLoading) return (
        <div className="reports-page space-y-4 pb-8">
            <div className="h-8 w-40 animate-pulse rounded-lg bg-slate-100/90" />
            <LoadingSkeleton.Stats count={2} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <LoadingSkeleton.Card count={2} />
            </div>
        </div>
    );

    return (
        <div className="reports-page space-y-4 pb-10 animate-in fade-in duration-300">
            <h2 className="section-title">Báo cáo<ReportFreshness query={query} /></h2>
            <AnalyticsDashboard report={report} />
        </div>
    );
}
