export function SmallRadios<T extends string>({ name, labelledBy, describedBy, value, onChange, options, disabled = false, className = "" }: {
    name: string;
    labelledBy: string;
    describedBy?: string;
    value: T;
    onChange: (value: T) => void;
    options: Array<{ value: T; label: string; detail?: string }>;
    disabled?: boolean;
    className?: string;
}) {
    return (
        <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy} className={`flex flex-col gap-1 ${className}`}>
            {options.map((o) => (
                <label
                    key={o.value}
                    className={`-mx-1 flex items-start gap-2.5 rounded-md px-1 py-1 text-sm text-gray-900 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-blue-500 dark:text-white ${disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer"}`}
                >
                    <input
                        type="radio"
                        name={name}
                        value={o.value}
                        checked={o.value === value}
                        disabled={disabled}
                        onChange={() => onChange(o.value)}
                        className={"mt-0.5 size-4 shrink-0 cursor-pointer border-gray-400 text-blue-600 accent-blue-600 focus:ring-0 focus:ring-offset-0 focus:outline-none disabled:cursor-not-allowed dark:border-gray-400 dark:bg-gray-700"}
                    />
                    <span className="min-w-0">
                        <span className="block">{o.label}</span>
                        {o.detail && <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-300">{o.detail}</span>}
                    </span>
                </label>
            ))}
        </div>
    );
}
