/** Báo số liệu đang hiện là bản lưu: đang cập nhật, hoặc chưa cập nhật được. */
export default function ReportFreshness({ query }) {
    const { data, isFetching, error, dataUpdatedAt, refetch } = query;
    if (!data) return null;
    if (isFetching) return <span role="status" className="text-xs font-normal normal-case tracking-normal"> · Đang cập nhật…</span>;
    if (!error) return null;
    const time = new Date(dataUpdatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
    return (
        <span role="alert" className="text-xs font-normal normal-case tracking-normal text-red-700">
            {' '}· Chưa cập nhật được, số liệu lúc {time}.{' '}
            <button type="button" className="underline" onClick={() => refetch()}>Thử lại</button>
        </span>
    );
}
