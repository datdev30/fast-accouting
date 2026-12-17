import { createContext, useContext } from 'react';

export const WorkingYearContext = createContext({
    year: 2025,
    availableYears: [2025],
    loading: true,
    setYear: async () => {},
    isAdmin: false,
});

export function useWorkingYear() {
    return useContext(WorkingYearContext);
}
