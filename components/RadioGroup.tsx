interface RadioOption<T extends string> {
  value: T;
  label: string;
}

interface RadioGroupProps<T extends string> {
  name: string;
  options: RadioOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function RadioGroup<T extends string>({
  name,
  options,
  value,
  onChange,
  className = "",
}: RadioGroupProps<T>) {
  return (
    <div className={`select-none ${className}`}>
      {options.map((option) => (
        <label
          key={option.value}
          className="flex items-center gap-2.5 text-xs text-gray-600 cursor-pointer group py-1"
        >
          <div className="relative flex items-center justify-center">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer appearance-none w-4 h-4 border-2 border-gray-300 rounded-full transition-all checked:border-highlight hover:border-gray-600 cursor-pointer"
            />
            <div className="absolute w-2 h-2 rounded-full bg-eigengrau pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity" />
          </div>
          <span className="group-hover:text-gray-900 transition-colors">
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}