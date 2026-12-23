import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TIME_ZONES } from "@/constants/time-zones";

interface TimeZoneSelectProps {
  id?: string;
  /** IANA time zone, or empty when none is chosen yet. */
  value: string | undefined;
  onValueChange: (value: string) => void;
}

const TimeZoneSelect = ({ id, value, onValueChange }: TimeZoneSelectProps) => {
  // A zone picked up from someone's browser may not be one we list; keep it selectable.
  const isUnlisted = Boolean(value) && !TIME_ZONES.some((zone) => zone.value === value);

  return (
    <Select value={value ?? ""} onValueChange={onValueChange}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder="Select a time zone" />
      </SelectTrigger>
      <SelectContent>
        {isUnlisted && value && <SelectItem value={value}>{value}</SelectItem>}
        {TIME_ZONES.map((zone) => (
          <SelectItem key={zone.value} value={zone.value}>
            {zone.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

export default TimeZoneSelect;
