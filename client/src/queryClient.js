import { QueryClient } from '@tanstack/react-query';
import { saveReport, restoreReports, REPORT_KEYS } from './utils/reportCache';

export const queryClient = new QueryClient();

// Số liệu báo cáo giữ suốt phiên và lưu trên máy để lần mở sau hiện ngay
REPORT_KEYS.forEach((key) => queryClient.setQueryDefaults([key], { gcTime: Infinity }));
restoreReports((key, data, updatedAt) => queryClient.setQueryData([key], data, { updatedAt }));

queryClient.getQueryCache().subscribe(({ type, action, query }) => {
    const [key] = query.queryKey;
    if (type === 'updated' && action.type === 'success' && REPORT_KEYS.includes(key)) {
        saveReport(key, query.state.data, query.state.dataUpdatedAt);
    }
});
