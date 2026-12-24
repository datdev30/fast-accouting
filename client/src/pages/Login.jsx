import React, { useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import AppBrandLogo from '../components/AppBrandLogo';
import { Lock, User, AlertCircle, Eye, EyeOff, ArrowRight, Check } from 'lucide-react';

const fieldClass =
    'min-h-12 w-full rounded-lg border border-slate-300 bg-white pl-11 pr-4 py-3 text-base text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/15';

export default function Login() {
    const [formData, setFormData] = useState({ username: '', password: '' });
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const { login } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();

    const usernameRef = useRef(null);
    const passwordRef = useRef(null);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);
        try {
            await login(formData.username, formData.password);
            navigate('/');
        } catch (err) {
            const message = getApiErrorMessage(err, 'Đăng nhập');
            setError(message);
            showToast('Đăng nhập không thành công', message, 'error', 5000);
            const lower = message.toLowerCase();
            if (lower.includes('mật khẩu') || lower.includes('password')) passwordRef.current?.focus();
            else if (lower.includes('tên đăng nhập') || lower.includes('tài khoản')) usernameRef.current?.focus();
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <main className="h-full overflow-y-auto bg-white text-slate-900 sm:bg-canvas" style={{ '--spacing': '0.25rem' }}>
            <div className="mx-auto flex min-h-full w-full flex-col sm:max-w-lg sm:justify-center sm:px-8 sm:pb-[max(2rem,var(--safe-b))] sm:pt-[max(2rem,var(--safe-t))] lg:max-w-6xl">
                <div className="grid flex-1 grid-rows-[auto_1fr] bg-white sm:flex-none sm:overflow-hidden sm:rounded-3xl sm:border sm:border-slate-200 sm:shadow-lift lg:grid-cols-2 lg:grid-rows-1">
                    <aside className="relative flex flex-col justify-between overflow-hidden bg-ink px-6 pb-12 pt-[max(1.75rem,var(--safe-t))] text-white sm:px-10 sm:pt-8 lg:p-12">
                        <div className="relative z-10 flex items-center gap-3">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white">
                                <AppBrandLogo variant="mark" alt="" className="h-10 w-10" />
                            </div>
                            <div>
                                <p className="font-heading text-lg font-semibold tracking-tight">FastAccounting</p>
                                <p className="mt-0.5 text-xs text-slate-300">SỔ CÔNG NỢ</p>
                            </div>
                        </div>
                        <div className="relative z-10 pt-8 lg:py-16">
                            <h2 className="font-heading text-2xl font-semibold leading-tight tracking-tight sm:text-3xl lg:text-4xl">Công nợ rõ ràng.<br /><span className="text-slate-300">Quản lý dễ dàng.</span></h2>
                            <p className="mt-5 hidden max-w-sm text-base leading-7 text-slate-300 lg:block">Tập trung khoản vay, giao dịch và đối chiếu công nợ trong một không gian làm việc.</p>
                            <ul className="mt-8 hidden space-y-4 text-sm text-slate-200 lg:block">
                                {['Theo dõi khoản vay và khách hàng', 'Ghi nhận thu chi, đối chiếu số dư', 'Tổng hợp báo cáo công nợ'].map((item) => (
                                    <li key={item} className="flex items-center gap-3"><Check className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden />{item}</li>
                                ))}
                            </ul>
                        </div>
                        <p className="relative z-10 hidden text-xs text-slate-300 lg:block">Gọn gàng trong quản lý. Chủ động trong công việc.</p>
                        <div className="pointer-events-none absolute -right-40 -top-24 h-96 w-96 rounded-full border border-white/10 lg:-bottom-40 lg:top-auto" aria-hidden />
                        <div className="pointer-events-none absolute -right-24 -top-8 h-64 w-64 rounded-full border border-white/10 lg:-bottom-24 lg:top-auto" aria-hidden />
                    </aside>

                    <section className="relative z-10 -mt-6 flex flex-col rounded-t-3xl bg-white px-6 pb-[max(2rem,var(--safe-b))] pt-8 sm:px-10 sm:pb-10 sm:pt-10 lg:mt-0 lg:justify-center lg:rounded-none lg:px-14 lg:py-12" aria-labelledby="login-heading">
                        <div className="mb-6 sm:mb-8">
                            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500">Chào mừng trở lại</p>
                            <h1 id="login-heading" className="font-heading text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Đăng nhập</h1>
                            <p className="mt-3 text-sm leading-6 text-slate-500">Truy cập tài khoản để tiếp tục quản lý công nợ.</p>
                        </div>
                        <form onSubmit={handleSubmit} className="mb-8 flex flex-col gap-5 sm:mb-0" aria-busy={isLoading}>
                        {error && (
                            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-medium text-red-700" role="alert">
                                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                                <span>{error}</span>
                            </div>
                        )}
                        <div>
                            <label htmlFor="username" className="mb-2 block text-sm font-semibold text-slate-700">Tên đăng nhập</label>
                            <div className="relative">
                                <User className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" aria-hidden />
                                <input
                                    ref={usernameRef}
                                    id="username"
                                    name="username"
                                    type="text"
                                    required
                                    autoComplete="username"
                                    className={fieldClass}
                                    placeholder="Tên đăng nhập"
                                    value={formData.username}
                                    onChange={(e) => {
                                        setFormData({ ...formData, username: e.target.value });
                                        if (error) setError('');
                                    }}
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-700">Mật khẩu</label>
                            <div className="relative">
                                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" aria-hidden />
                                <input
                                    ref={passwordRef}
                                    id="password"
                                    name="password"
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    autoComplete="current-password"
                                    className={`${fieldClass} pr-12`}
                                    placeholder="Mật khẩu"
                                    value={formData.password}
                                    onChange={(e) => {
                                        setFormData({ ...formData, password: e.target.value });
                                        if (error) setError('');
                                    }}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                                >
                                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                                </button>
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="mt-2 flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-ink px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isLoading ? <><div className="spinner" /><span>Đang đăng nhập…</span></> : <><span>Đăng nhập</span><ArrowRight className="h-4 w-4" aria-hidden /></>}
                        </button>
                        </form>
                        <div className="mt-auto border-t border-slate-100 pt-6 text-center sm:mt-8 text-sm leading-6 text-slate-500">
                            <p className="font-medium text-slate-700">Bạn quên mật khẩu?</p>
                            <p>Vui lòng liên hệ quản trị viên để được hỗ trợ.</p>
                        </div>
                    </section>
                </div>
                <p className="mt-6 hidden text-center text-xs text-slate-500 sm:block">FastAccounting · Hệ thống quản lý công nợ</p>
            </div>
        </main>
    );
}
