interface PaletteProps {
  palette: string[];
  selected: number;
  onSelect: (color: number) => void;
}

export function Palette({ palette, selected, onSelect }: PaletteProps) {
  return (
    <div className="palette" role="listbox" aria-label="Color palette">
      {palette.map((color, index) => (
        <button
          key={color}
          type="button"
          role="option"
          aria-selected={selected === index}
          aria-label={`Color ${index + 1}: ${color}`}
          className={`swatch ${selected === index ? 'selected' : ''}`}
          style={{ backgroundColor: color }}
          onClick={() => onSelect(index)}
        />
      ))}
    </div>
  );
}
