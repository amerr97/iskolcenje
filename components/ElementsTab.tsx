
import React, { useMemo, useState } from 'react';
import { DirectionData, StationData } from '../types';
import { formatDMS, radiansToDMS } from '../utils';
import { List, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';

interface ElementsTabProps {
  station: StationData;
  dirUgaoSO: number | null;
  distSO?: number | null;
  dirUgaoSO2?: number | null;
  distSO2?: number | null;
  directionsToPoints: DirectionData[];
}

type SortField = 'hz1' | 'hz2' | 'distance';
type SortDirection = 'asc' | 'desc';

const normalizeAngle = (rad: number): number => {
  let normalized = rad % (2 * Math.PI);
  if (normalized < 0) normalized += 2 * Math.PI;
  return normalized;
};

const ElementsTab: React.FC<ElementsTabProps> = ({
  station,
  dirUgaoSO,
  distSO = null,
  dirUgaoSO2 = null,
  distSO2 = null,
  directionsToPoints,
}) => {
  const [sortField, setSortField] = useState<SortField>('hz1');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const isReady = dirUgaoSO !== null && directionsToPoints.length > 0;
  const hasSecondOrientation = Boolean(station.useTwoPointOrientation && dirUgaoSO2 !== null);

  const effectiveSortField: SortField = sortField === 'hz2' && !hasSecondOrientation ? 'hz1' : sortField;

  const handleSort = (field: SortField) => {
    if (effectiveSortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (effectiveSortField !== field) return <ArrowUpDown className="w-3.5 h-3.5 opacity-50" />;
    return sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />;
  };

  const sortedElements = useMemo(() => {
    if (dirUgaoSO === null) return [];

    const rows = directionsToPoints.map((direction) => {
      const hzRad = normalizeAngle(direction.directionAngle - dirUgaoSO);
      const hz2Rad = normalizeAngle(hzRad + Math.PI);

      const hzOrient2Rad = hasSecondOrientation && dirUgaoSO2 !== null
        ? normalizeAngle(direction.directionAngle - dirUgaoSO2)
        : null;
      const hzOrient2Face2Rad = hzOrient2Rad !== null
        ? normalizeAngle(hzOrient2Rad + Math.PI)
        : null;

      return {
        ...direction,
        hzRad,
        hz2Rad,
        hzOrient2Rad,
        hzOrient2Face2Rad,
      };
    });

    const factor = sortDirection === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      if (effectiveSortField === 'distance') {
        return (a.distance - b.distance) * factor;
      }
      if (effectiveSortField === 'hz2') {
        return ((a.hzOrient2Rad ?? 0) - (b.hzOrient2Rad ?? 0)) * factor;
      }
      return (a.hzRad - b.hzRad) * factor;
    });

    return rows;
  }, [dirUgaoSO, dirUgaoSO2, directionsToPoints, hasSecondOrientation, effectiveSortField, sortDirection]);

  const orient1Label = station.orientationNumber || 'B';
  const orient2Label = station.orientationNumber2 || 'C';
  const anyExceedsO1 = distSO !== null && sortedElements.some((d) => d.distance > distSO);
  const anyExceedsO2 = hasSecondOrientation && distSO2 !== null && sortedElements.some((d) => d.distance > distSO2);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {/* Main Title Bar */}
        <div className="p-4 md:p-6 bg-slate-900 text-white">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <h2 className="text-lg md:text-xl font-bold flex items-center gap-2">
              <List className="text-indigo-400 w-5 h-5" /> 4. Elementi iskolčenja
            </h2>
            <div className="bg-slate-800 px-4 py-2 rounded-xl border border-slate-700 w-full sm:w-auto shadow-inner">
              <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest leading-none mb-1">Trenutni proračun</p>
              <p className="text-xs md:text-sm font-bold truncate">
                Stanica: <span className="text-white">{station.stationNumber || '?'}</span> 
                <span className="mx-2 opacity-30">|</span> 
                {hasSecondOrientation ? (
                  <>
                    O1: <span className="text-white">{orient1Label}</span>
                    <span className="mx-2 opacity-30">|</span>
                    O2: <span className="text-white">{orient2Label}</span>
                  </>
                ) : (
                  <>
                    Orijentacija: <span className="text-white">{orient1Label}</span>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        {!isReady ? (
          <div className="p-12 text-center text-slate-400 bg-slate-50 border-t border-slate-100 italic">
            Potrebno je učitati tačke i sračunati bazni direkcioni ugao u prethodnim koracima.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-full table-auto">
              <thead>
                <tr className="bg-slate-100 text-[10px] md:text-xs font-bold text-slate-600 tracking-wider border-b border-slate-200">
                  <th className="p-2 md:p-4 w-16 md:w-24 whitespace-nowrap">Tačka</th>
                  <th className="p-2 md:p-4 whitespace-nowrap text-center">
                    <button
                      type="button"
                      onClick={() => handleSort('hz1')}
                      title={sortDirection === 'asc' ? 'Sortiraj: veće → manje' : 'Sortiraj: manje → veće'}
                      className="inline-flex items-center justify-center gap-1 hover:text-indigo-700 transition-colors"
                    >
                      {hasSecondOrientation ? `Hz-I (${orient1Label})` : 'Hz-I'}
                      {renderSortIcon('hz1')}
                    </button>
                  </th>
                  <th className="p-2 md:p-4 whitespace-nowrap text-center">
                    {hasSecondOrientation ? `Hz-II (${orient1Label})` : 'Hz-II'}
                  </th>
                  {hasSecondOrientation && (
                    <>
                      <th className="p-2 md:p-4 whitespace-nowrap text-center bg-slate-200/60">
                        <button
                          type="button"
                          onClick={() => handleSort('hz2')}
                          title={sortDirection === 'asc' ? 'Sortiraj: veće → manje' : 'Sortiraj: manje → veće'}
                          className="inline-flex items-center justify-center gap-1 hover:text-indigo-700 transition-colors"
                        >
                          Hz-I ({orient2Label})
                          {renderSortIcon('hz2')}
                        </button>
                      </th>
                      <th className="p-2 md:p-4 whitespace-nowrap text-center bg-slate-200/60">
                        Hz-II ({orient2Label})
                      </th>
                    </>
                  )}
                  <th className="p-2 md:p-4 whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('distance')}
                      title={sortDirection === 'asc' ? 'Sortiraj: veće → manje' : 'Sortiraj: manje → veće'}
                      className="inline-flex items-center justify-end gap-1 hover:text-indigo-700 transition-colors ml-auto"
                    >
                      Dužina [m]
                      {renderSortIcon('distance')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {sortedElements.map((d, i) => {
                  const exceedsO1 = distSO !== null && d.distance > distSO;
                  const exceedsO2 = hasSecondOrientation && distSO2 !== null && d.distance > distSO2;
                  const exceedsAll = hasSecondOrientation ? exceedsO1 && exceedsO2 : exceedsO1;
                  const baseRowBg = i % 2 === 0 ? 'bg-white' : 'bg-slate-200/40';
                  return (
                    <tr 
                      key={`${d.pointNumber}-${i}`}
                      className={`group transition-colors text-[11px] md:text-sm ${
                        exceedsAll ? 'bg-red-50 hover:bg-red-100/80' : `${baseRowBg} hover:bg-indigo-100/50`
                      }`}
                    >
                      <td className={`p-2 md:p-4 font-bold border-r border-slate-200/50 whitespace-nowrap ${
                        exceedsAll ? 'text-red-900' : 'text-slate-900'
                      }`}>
                        {d.pointNumber}
                      </td>
                      <td className={`p-2 md:p-4 font-mono font-medium whitespace-nowrap text-center tracking-tighter sm:tracking-normal ${
                        exceedsO1
                          ? 'bg-red-50 group-hover:bg-red-100/80 text-red-800'
                          : 'text-indigo-700'
                      }`}>
                        {formatDMS(radiansToDMS(d.hzRad))}
                      </td>
                      <td className={`p-2 md:p-4 font-mono whitespace-nowrap text-center tracking-tighter sm:tracking-normal ${
                        exceedsO1
                          ? 'bg-red-50 group-hover:bg-red-100/80 text-red-700'
                          : 'text-slate-600'
                      }`}>
                        {formatDMS(radiansToDMS(d.hz2Rad))}
                      </td>
                      {hasSecondOrientation && (
                        <>
                          <td className={`p-2 md:p-4 font-mono font-medium whitespace-nowrap text-center tracking-tighter sm:tracking-normal ${
                            exceedsO2
                              ? 'bg-red-50 group-hover:bg-red-100/80 text-red-800'
                              : 'text-slate-900 bg-slate-100/60'
                          }`}>
                            {d.hzOrient2Rad !== null ? formatDMS(radiansToDMS(d.hzOrient2Rad)) : '-'}
                          </td>
                          <td className={`p-2 md:p-4 font-mono whitespace-nowrap text-center tracking-tighter sm:tracking-normal ${
                            exceedsO2
                              ? 'bg-red-50 group-hover:bg-red-100/80 text-red-700'
                              : 'text-slate-600 bg-slate-100/60'
                          }`}>
                            {d.hzOrient2Face2Rad !== null ? formatDMS(radiansToDMS(d.hzOrient2Face2Rad)) : '-'}
                          </td>
                        </>
                      )}
                      <td className={`p-2 md:p-4 font-mono font-bold text-right whitespace-nowrap ${
                        exceedsAll ? 'text-red-700' : 'text-slate-800'
                      }`}>
                        {d.distance.toFixed(3)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        
        <div className="p-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10px] md:text-[11px] text-slate-400 font-medium">
          <div className="flex flex-wrap items-center gap-3">
             <span className="bg-white border border-slate-200 px-2 py-0.5 rounded shadow-sm text-slate-500">Hz = v<sub>SP</sub> - v<sub>SO</sub></span>
             {distSO !== null && (
               <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border ${
                 anyExceedsO1
                   ? 'bg-red-50 border-red-200 text-red-700'
                   : 'bg-white border-slate-200 text-slate-500'
               }`}>
                 <span className="w-2.5 h-2.5 rounded-sm bg-red-200 border border-red-300 shrink-0" />
                 {hasSecondOrientation ? `${orient1Label}: ` : ''}Dužina &gt; {distSO.toFixed(3)} m
               </span>
             )}
             {hasSecondOrientation && distSO2 !== null && (
               <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border ${
                 anyExceedsO2
                   ? 'bg-red-50 border-red-200 text-red-700'
                   : 'bg-white border-slate-200 text-slate-500'
               }`}>
                 <span className="w-2.5 h-2.5 rounded-sm bg-red-200 border border-red-300 shrink-0" />
                 {orient2Label}: Dužina &gt; {distSO2.toFixed(3)} m
               </span>
             )}
             <span className="italic hidden sm:inline">Format: Stepen° Minuta' Sekunda''</span>
          </div>
          <span className="font-bold text-slate-300 tracking-widest uppercase">E iskolčenje</span>
        </div>
      </div>
    </div>
  );
};

export default ElementsTab;
