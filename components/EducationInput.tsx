import React, { useEffect, useState } from 'react';
import {
  addCustomEducationQualification,
  addCustomEducationSpecialization,
  findQualificationForValue,
  getAllEducationQualifications,
  getEducationSpecializationsFor,
} from '../data/allEducationDegrees';

export interface EducationInputProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  selectClassName?: string;
  showCustomOption?: boolean;
}

export const EducationInput: React.FC<EducationInputProps> = ({
  value,
  onChange,
  placeholder = '-- Select Qualification --',
  className = '',
  selectClassName,
  showCustomOption = true,
}) => {
  const [, setRefreshTick] = useState(0);
  const [selectedQual, setSelectedQual] = useState<string>(() => findQualificationForValue(value));
  const [addingQual, setAddingQual] = useState(false);
  const [newQualText, setNewQualText] = useState('');
  const [addingSpec, setAddingSpec] = useState(false);
  const [newSpecText, setNewSpecText] = useState('');

  useEffect(() => {
    const onUpdate = () => setRefreshTick((t) => t + 1);
    window.addEventListener('srk-education-updated', onUpdate);
    return () => window.removeEventListener('srk-education-updated', onUpdate);
  }, []);

  useEffect(() => {
    const detected = findQualificationForValue(value);
    if (detected) {
      setSelectedQual(detected);
    } else if (!value) {
      setSelectedQual('');
    }
  }, [value]);

  const qualifications = getAllEducationQualifications();
  const specializations = getEducationSpecializationsFor(selectedQual);
  const isValueInSpecs = Boolean(
    value && specializations.some((s) => s.toLowerCase() === value.trim().toLowerCase())
  );
  const isValueAQual = Boolean(
    value && qualifications.some((q) => q.toLowerCase() === value.trim().toLowerCase())
  );

  const defaultSelectClass =
    'h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white font-medium transition-colors cursor-pointer';
  const selectStyle = selectClassName || className || defaultSelectClass;

  const handleQualChange = (nextQual: string) => {
    if (nextQual === '__add_qual__') {
      setAddingQual(true);
      setNewQualText('');
      return;
    }
    setAddingQual(false);
    setSelectedQual(nextQual);
    onChange(nextQual);
  };

  const handleSpecChange = (nextSpec: string) => {
    if (nextSpec === '__add_spec__') {
      setAddingSpec(true);
      setNewSpecText('');
      return;
    }
    setAddingSpec(false);
    if (!nextSpec) {
      onChange(selectedQual);
    } else {
      onChange(nextSpec);
    }
  };

  const saveNewQual = () => {
    const saved = addCustomEducationQualification(newQualText);
    if (saved) {
      setSelectedQual(saved);
      onChange(saved);
    }
    setAddingQual(false);
    setNewQualText('');
  };

  const saveNewSpec = () => {
    const targetQual = selectedQual || 'Other / Certification';
    const saved = addCustomEducationSpecialization(targetQual, newSpecText);
    if (saved) {
      if (!selectedQual) setSelectedQual(targetQual);
      onChange(saved);
    }
    setAddingSpec(false);
    setNewSpecText('');
  };

  return (
    <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
      {/* 1. Qualification Dropdown */}
      <div>
        {addingQual ? (
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={newQualText}
              onChange={(e) => setNewQualText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  saveNewQual();
                }
              }}
              placeholder="New qualification..."
              className={selectStyle}
              autoFocus
            />
            <button
              type="button"
              onClick={saveNewQual}
              className="h-9 px-2.5 rounded-xl bg-[#111215] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setAddingQual(false)}
              className="h-9 px-2 rounded-xl border border-[#E4E7DC] bg-white text-[#575A51] text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>
        ) : (
          <select
            value={selectedQual}
            onChange={(e) => handleQualChange(e.target.value)}
            className={selectStyle}
          >
            <option value="">{placeholder}</option>
            {qualifications.map((qual) => (
              <option key={qual} value={qual}>
                {qual}
              </option>
            ))}
            {showCustomOption && (
              <option value="__add_qual__">+ Add Qualification...</option>
            )}
          </select>
        )}
      </div>

      {/* 2. Specialization Dropdown */}
      <div>
        {addingSpec ? (
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={newSpecText}
              onChange={(e) => setNewSpecText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  saveNewSpec();
                }
              }}
              placeholder="New specialization..."
              className={selectStyle}
              autoFocus
            />
            <button
              type="button"
              onClick={saveNewSpec}
              className="h-9 px-2.5 rounded-xl bg-[#111215] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setAddingSpec(false)}
              className="h-9 px-2 rounded-xl border border-[#E4E7DC] bg-white text-[#575A51] text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>
        ) : (
          <select
            value={isValueInSpecs ? value : (!isValueAQual && value ? value : '')}
            onChange={(e) => handleSpecChange(e.target.value)}
            disabled={!selectedQual && !value}
            className={`${selectStyle} ${!selectedQual && !value ? 'opacity-60 cursor-not-allowed' : ''}`}
          >
            <option value="">
              {selectedQual ? '-- Select Specialization --' : '-- Pick Qualification First --'}
            </option>
            {value && !isValueInSpecs && !isValueAQual && (
              <option value={value}>{value}</option>
            )}
            {specializations.map((spec) => (
              <option key={spec} value={spec}>
                {spec}
              </option>
            ))}
            {showCustomOption && selectedQual && (
              <option value="__add_spec__">+ Add Specialization...</option>
            )}
          </select>
        )}
      </div>
    </div>
  );
};
