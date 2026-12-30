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
  const [newSubject, setNewSubject] = useState("");
  const [otherSubject, setOtherSubject] = useState("");

  const isOtherSubject = newSubject === OTHER_SUBJECT;
  const subjectToAdd = (isOtherSubject ? otherSubject : newSubject).trim();

  const addSubject = () => {
    if (subjectToAdd && !subjects.includes(subjectToAdd)) {
      onChange([...subjects, subjectToAdd]);
      setNewSubject("");
      setOtherSubject("");
    }
  };

  const removeSubject = (subject: string) => {
    onChange(subjects.filter((s) => s !== subject));
  };

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      <div className="flex gap-2">
        <Select value={newSubject} onValueChange={setNewSubject}>
          <SelectTrigger className="w-full">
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
          <Input
            type="text"
            placeholder="Enter subject"
            aria-label="Other subject"
            value={otherSubject}
            onChange={(e) => setOtherSubject(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addSubject();
              }
            }}
          />
        )}

        <Button
          type="button"
          onClick={addSubject}
          size="sm"
          disabled={!subjectToAdd || subjects.includes(subjectToAdd)}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {subjects.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {subjects.map((subject) => (
            <Badge key={subject} variant="secondary" className="flex items-center gap-1">
              {subject}
              <button
                type="button"
                onClick={() => removeSubject(subject)}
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