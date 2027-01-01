import { useState } from "react";
import { Plus, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OTHER_SUBJECT, SUBJECT_OPTIONS } from "@/constants/subjects";

interface SubjectsOfInterestFieldProps {
  subjects: string[];
  onChange: (nextSubjects: string[]) => void;
  title?: string;
}

export function SubjectsOfInterestField({
  subjects,
  onChange,
  title = "Subjects of Interest",
}: SubjectsOfInterestFieldProps) {
  const [selected, setSelected] = useState("");
  const [otherSubject, setOtherSubject] = useState("");

  const isOtherSubject = selected === OTHER_SUBJECT;
  const subjectToAdd = otherSubject.trim();

  // Listed subjects are added as soon as they are picked, so saving the form can't drop one.
  const handleSelect = (value: string) => {
    if (value === OTHER_SUBJECT) {
      setSelected(value);
      return;
    }
    if (value && !subjects.includes(value)) onChange([...subjects, value]);
    setSelected("");
    setOtherSubject("");
  };

  const addOtherSubject = () => {
    if (subjectToAdd && !subjects.includes(subjectToAdd)) {
      onChange([...subjects, subjectToAdd]);
      setSelected("");
      setOtherSubject("");
    }
  };

  const removeSubject = (subject: string) => {
    onChange(subjects.filter((s) => s !== subject));
  };

  return (
    <div className="space-y-4">
      {title && <h3 className="text-lg font-semibold">{title}</h3>}
      <div className="flex gap-2">
        <Select value={selected} onValueChange={handleSelect}>
          <SelectTrigger className="w-full" aria-label="Subject of interest">
            <SelectValue placeholder="Select a subject" />
          </SelectTrigger>
          <SelectContent>
            {SUBJECT_OPTIONS.filter(
              (subject) => subject === OTHER_SUBJECT || !subjects.includes(subject),
            ).map((subject) => (
              <SelectItem key={subject} value={subject}>
                {subject}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {isOtherSubject && (
          <>
            <Input
              type="text"
              placeholder="Enter subject"
              aria-label="Other subject"
              value={otherSubject}
              onChange={(e) => setOtherSubject(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addOtherSubject();
                }
              }}
            />
            <Button
              type="button"
              onClick={addOtherSubject}
              size="sm"
              aria-label="Add subject"
              disabled={!subjectToAdd || subjects.includes(subjectToAdd)}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </>
        )}
      </div>

      {subjects.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {subjects.map((subject) => (
            <Badge key={subject} variant="secondary" className="flex items-center gap-1">
              {subject}
              <button
                type="button"
                onClick={() => removeSubject(subject)}
                aria-label={`Remove ${subject}`}
                className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
