
import React from 'react';
import { DirectionData, PointData, StationData } from '../types';
import { formatDMS, radiansToDMS, saveBlobWithFilePicker } from '../utils';
import { Download, FileText, FileDown } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type PdfFontCache = {
  sansRegular: string;
  sansBold: string;
  monoRegular: string;
};

let pdfFontCachePromise: Promise<PdfFontCache | null> | null = null;

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const loadPdfFonts = (): Promise<PdfFontCache | null> => {
  if (!pdfFontCachePromise) {
    pdfFontCachePromise = (async () => {
      try {
        const [sansRes, sansBoldRes, monoRes] = await Promise.all([
          fetch('./fonts/DejaVuSans.ttf'),
          fetch('./fonts/DejaVuSans-Bold.ttf'),
          fetch('./fonts/DejaVuSansMono.ttf'),
        ]);
        if (!sansRes.ok || !sansBoldRes.ok || !monoRes.ok) {
          return null;
        }
        const [sansBuf, sansBoldBuf, monoBuf] = await Promise.all([
          sansRes.arrayBuffer(),
          sansBoldRes.arrayBuffer(),
          monoRes.arrayBuffer(),
        ]);
        return {
          sansRegular: arrayBufferToBase64(sansBuf),
          sansBold: arrayBufferToBase64(sansBoldBuf),
          monoRegular: arrayBufferToBase64(monoBuf),
        };
      } catch (error) {
        console.warn('Ne mogu učitati PDF Unicode fontove, koristim podrazumijevane:', error);
        return null;
      }
    })();
  }
  return pdfFontCachePromise;
};

const toPdfSafeAscii = (text: string): string =>
  text
    .replace(/č|ć/g, 'c')
    .replace(/Č|Ć/g, 'C')
    .replace(/đ/g, 'dj')
    .replace(/Đ/g, 'Dj')
    .replace(/š/g, 's')
    .replace(/Š/g, 'S')
    .replace(/ž/g, 'z')
    .replace(/Ž/g, 'Z');

interface ExportTabProps {
  station: StationData;
  dirUgaoSO: number | null;
  distSO?: number | null;
  dirUgaoSO2?: number | null;
  distSO2?: number | null;
  directionsToPoints: DirectionData[];
  points: PointData[];
}

type DxfPoint = {
  label: string;
  y: number;
  x: number;
  z?: number;
};

const sanitizeDxfText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\r\n]+/g, ' ')
    .trim();

const dxfPair = (code: number, value: string | number): string => `${code}\r\n${value}\r\n`;

const formatDxfNumber = (value: number): string => Number.isFinite(value) ? Number(value.toFixed(6)).toString() : '0';

const DXF_LAYERS = {
  points: 'tacke',
  lines: 'slinije',
  labels: 'brojevi_tacaka',
};

const buildDxf = (points: PointData[], station: StationData): string => {
  const ya = parseFloat(station.ya);
  const xa = parseFloat(station.xa);
  const yb = parseFloat(station.yb);
  const xb = parseFloat(station.xb);
  const hasTwoPointOrientation = Boolean(station.useTwoPointOrientation);
  const yc = hasTwoPointOrientation ? parseFloat(station.yc ?? '') : NaN;
  const xc = hasTwoPointOrientation ? parseFloat(station.xc ?? '') : NaN;

  const dxfPoints: DxfPoint[] = points.map((p) => ({
    label: p.pointNumber,
    y: p.y,
    x: p.x,
    z: p.z,
  }));
  const stationPoint: DxfPoint | null = !isNaN(ya) && !isNaN(xa)
    ? { label: station.stationNumber || 'S', y: ya, x: xa, z: 0 }
    : null;
  const orientationPoint: DxfPoint | null = !isNaN(yb) && !isNaN(xb)
    ? { label: station.orientationNumber || 'O', y: yb, x: xb, z: 0 }
    : null;
  const orientationPoint2: DxfPoint | null = !isNaN(yc) && !isNaN(xc)
    ? { label: station.orientationNumber2 || 'O2', y: yc, x: xc, z: 0 }
    : null;
  const allDrawingPoints = [
    ...dxfPoints,
    ...(stationPoint ? [stationPoint] : []),
    ...(orientationPoint ? [orientationPoint] : []),
    ...(orientationPoint2 ? [orientationPoint2] : []),
  ];

  const allY = allDrawingPoints.map((p) => p.y).filter((v) => !isNaN(v));
  const allX = allDrawingPoints.map((p) => p.x).filter((v) => !isNaN(v));
  const rangeY = allY.length ? Math.max(...allY) - Math.min(...allY) : 1;
  const rangeX = allX.length ? Math.max(...allX) - Math.min(...allX) : 1;
  const drawingSize = Math.max(rangeY, rangeX, 1);
  const textHeight = drawingSize * 0.012;
  const textOffset = drawingSize * 0.008;

  let dxf = '';
  dxf += dxfPair(0, 'SECTION');
  dxf += dxfPair(2, 'HEADER');
  dxf += dxfPair(0, 'ENDSEC');

  dxf += dxfPair(0, 'SECTION');
  dxf += dxfPair(2, 'TABLES');
  dxf += dxfPair(0, 'TABLE');
  dxf += dxfPair(2, 'LAYER');
  dxf += dxfPair(70, 4);
  [
    { name: '0', color: 7 },
    { name: DXF_LAYERS.points, color: 7 },
    { name: DXF_LAYERS.lines, color: 1 },
    { name: DXF_LAYERS.labels, color: 7 },
  ].forEach((layer) => {
    dxf += dxfPair(0, 'LAYER');
    dxf += dxfPair(2, layer.name);
    dxf += dxfPair(70, 0);
    dxf += dxfPair(62, layer.color);
    dxf += dxfPair(6, 'CONTINUOUS');
  });
  dxf += dxfPair(0, 'ENDTAB');
  dxf += dxfPair(0, 'ENDSEC');

  dxf += dxfPair(0, 'SECTION');
  dxf += dxfPair(2, 'ENTITIES');

  if (!isNaN(ya) && !isNaN(xa) && !isNaN(yb) && !isNaN(xb)) {
    dxf += dxfPair(0, 'LINE');
    dxf += dxfPair(8, DXF_LAYERS.lines);
    dxf += dxfPair(10, formatDxfNumber(ya));
    dxf += dxfPair(20, formatDxfNumber(xa));
    dxf += dxfPair(30, 0);
    dxf += dxfPair(11, formatDxfNumber(yb));
    dxf += dxfPair(21, formatDxfNumber(xb));
    dxf += dxfPair(31, 0);
  }
  if (!isNaN(ya) && !isNaN(xa) && !isNaN(yc) && !isNaN(xc)) {
    dxf += dxfPair(0, 'LINE');
    dxf += dxfPair(8, DXF_LAYERS.lines);
    dxf += dxfPair(10, formatDxfNumber(ya));
    dxf += dxfPair(20, formatDxfNumber(xa));
    dxf += dxfPair(30, 0);
    dxf += dxfPair(11, formatDxfNumber(yc));
    dxf += dxfPair(21, formatDxfNumber(xc));
    dxf += dxfPair(31, 0);
  }

  const addPoint = (p: DxfPoint) => {
    dxf += dxfPair(0, 'POINT');
    dxf += dxfPair(8, DXF_LAYERS.points);
    dxf += dxfPair(10, formatDxfNumber(p.y));
    dxf += dxfPair(20, formatDxfNumber(p.x));
    dxf += dxfPair(30, formatDxfNumber(p.z ?? 0));
  };

  const addText = (p: DxfPoint, offsetY: number, offsetX: number) => {
    dxf += dxfPair(0, 'TEXT');
    dxf += dxfPair(8, DXF_LAYERS.labels);
    dxf += dxfPair(10, formatDxfNumber(p.y + offsetY));
    dxf += dxfPair(20, formatDxfNumber(p.x + offsetX));
    dxf += dxfPair(30, formatDxfNumber(p.z ?? 0));
    dxf += dxfPair(40, formatDxfNumber(textHeight));
    dxf += dxfPair(1, sanitizeDxfText(p.label));
    dxf += dxfPair(7, 'STANDARD');
    dxf += dxfPair(50, 0);
  };

  dxfPoints.forEach((p) => {
    addPoint(p);
    addText(p, textOffset, -textOffset * 0.5);
  });
  if (orientationPoint) {
    addPoint(orientationPoint);
    addText(orientationPoint, textOffset, -textOffset * 0.5);
  }
  if (orientationPoint2) {
    addPoint(orientationPoint2);
    addText(orientationPoint2, textOffset, -textOffset * 0.5);
  }
  if (stationPoint) {
    addPoint(stationPoint);
    addText(stationPoint, textOffset, -textOffset * 0.5);
  }

  dxf += dxfPair(0, 'ENDSEC');
  dxf += dxfPair(0, 'EOF');
  return dxf;
};

const normalizeAngle = (rad: number): number => {
  let normalized = rad % (2 * Math.PI);
  if (normalized < 0) normalized += 2 * Math.PI;
  return normalized;
};

const csvCell = (value: string | number): string => {
  const str = String(value);
  if (/[;"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const getStakeoutRows = (
  directionsToPoints: DirectionData[],
  dirUgaoSO: number,
  dirUgaoSO2: number | null
) => {
  return directionsToPoints
    .map((direction) => {
      const hzRad = normalizeAngle(direction.directionAngle - dirUgaoSO);
      const hz2Rad = normalizeAngle(hzRad + Math.PI);
      const hzOrient2Rad = dirUgaoSO2 !== null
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
    })
    .sort((a, b) => a.hzRad - b.hzRad);
};

const ExportTab: React.FC<ExportTabProps> = ({
  station,
  dirUgaoSO,
  distSO = null,
  dirUgaoSO2 = null,
  distSO2 = null,
  directionsToPoints,
  points,
}) => {
  const hasSecondOrientation = Boolean(station.useTwoPointOrientation && dirUgaoSO2 !== null);
  const stationLabel = station.stationNumber || 'A';
  const orient1Label = station.orientationNumber || 'B';
  const orient2Label = station.orientationNumber2 || 'C';

  const exportCSV = async () => {
    if (dirUgaoSO === null || directionsToPoints.length === 0) return;

    const rows = getStakeoutRows(directionsToPoints, dirUgaoSO, hasSecondOrientation ? dirUgaoSO2 : null);
    const lines: string[] = [];

    if (hasSecondOrientation) {
      lines.push(
        [
          `Iskolčenje ${stationLabel}`,
          `O1: ${orient1Label}`,
          `O2: ${orient2Label}`,
        ].map(csvCell).join(';')
      );
      lines.push(
        [
          'Tačka',
          `Hz-I (${orient1Label})`,
          `Hz-II (${orient1Label})`,
          `Hz-I (${orient2Label})`,
          `Hz-II (${orient2Label})`,
          'Dužina [m]',
        ].map(csvCell).join(';')
      );
      rows.forEach((d) => {
        lines.push(
          [
            d.pointNumber,
            formatDMS(radiansToDMS(d.hzRad)),
            formatDMS(radiansToDMS(d.hz2Rad)),
            d.hzOrient2Rad !== null ? formatDMS(radiansToDMS(d.hzOrient2Rad)) : '',
            d.hzOrient2Face2Rad !== null ? formatDMS(radiansToDMS(d.hzOrient2Face2Rad)) : '',
            d.distance.toFixed(3),
          ].map(csvCell).join(';')
        );
      });
    } else {
      lines.push(
        [
          `Iskolčenje ${stationLabel}`,
          `Orijentacija ${orient1Label}`,
        ].map(csvCell).join(';')
      );
      lines.push(
        ['Tačka', 'Hz-I', 'Hz-II', 'Dužina [m]'].map(csvCell).join(';')
      );
      rows.forEach((d) => {
        lines.push(
          [
            d.pointNumber,
            formatDMS(radiansToDMS(d.hzRad)),
            formatDMS(radiansToDMS(d.hz2Rad)),
            d.distance.toFixed(3),
          ].map(csvCell).join(';')
        );
      });
    }

    // UTF-8 BOM + CRLF + ';' delimiter ensure clean Excel import with Bosnian characters and degree symbol.
    const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
    const defaultName = `elementi_iskolcenja_${station.stationNumber || 'izvoz'}.csv`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });

    try {
      await saveBlobWithFilePicker({
        defaultName,
        mimeType: 'text/csv',
        blob,
      });
    } catch (error) {
      console.error('Greška prilikom izvoza CSV:', error);
      alert('Došlo je do greške prilikom čuvanja CSV fajla.');
    }
  };

  const exportPDF = async () => {
    if (dirUgaoSO === null || directionsToPoints.length === 0) return;

    const rows = getStakeoutRows(directionsToPoints, dirUgaoSO, hasSecondOrientation ? dirUgaoSO2 : null);
    const defaultName = `elementi_iskolcenja_${station.stationNumber || 'izvoz'}.pdf`;

    try {
      const fonts = await loadPdfFonts();
      const doc = new jsPDF({
        orientation: hasSecondOrientation ? 'landscape' : 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const useUnicode = Boolean(fonts);
      if (fonts) {
        doc.addFileToVFS('DejaVuSans.ttf', fonts.sansRegular);
        doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
        doc.addFileToVFS('DejaVuSans-Bold.ttf', fonts.sansBold);
        doc.addFont('DejaVuSans-Bold.ttf', 'DejaVuSans', 'bold');
        doc.addFileToVFS('DejaVuSansMono.ttf', fonts.monoRegular);
        doc.addFont('DejaVuSansMono.ttf', 'DejaVuSansMono', 'normal');
      }

      const sansFont = useUnicode ? 'DejaVuSans' : 'helvetica';
      const monoFont = useUnicode ? 'DejaVuSansMono' : 'courier';
      const t = (text: string) => (useUnicode ? text : toPdfSafeAscii(text));

      const pageWidth = doc.internal.pageSize.getWidth();
      const titleText = hasSecondOrientation
        ? t(`Iskolčenje ${stationLabel}  |  O1: ${orient1Label}  |  O2: ${orient2Label}`)
        : t(`Iskolčenje ${stationLabel}  |  Orijentacija: ${orient1Label}`);

      doc.setFont(sansFont, 'bold');
      doc.setFontSize(14);
      doc.setTextColor(15, 23, 42);
      doc.text(titleText, pageWidth / 2, 16, { align: 'center' });

      const subtitleParts: string[] = [];
      if (distSO !== null) {
        subtitleParts.push(
          t(`${hasSecondOrientation ? `${orient1Label}: ` : ''}d = ${distSO.toFixed(3)} m`)
        );
      }
      if (hasSecondOrientation && distSO2 !== null) {
        subtitleParts.push(t(`${orient2Label}: d = ${distSO2.toFixed(3)} m`));
      }
      if (subtitleParts.length > 0) {
        doc.setFont(sansFont, 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(100, 116, 139);
        doc.text(subtitleParts.join('   |   '), pageWidth / 2, 22, { align: 'center' });
      }

      const headRow = hasSecondOrientation
        ? [
            t('Tačka'),
            t(`Hz-I (${orient1Label})`),
            t(`Hz-II (${orient1Label})`),
            t(`Hz-I (${orient2Label})`),
            t(`Hz-II (${orient2Label})`),
            t('Dužina [m]'),
          ]
        : [t('Tačka'), 'Hz-I', 'Hz-II', t('Dužina [m]')];

      const rowFlags = rows.map((d) => {
        const exceedsO1 = distSO !== null && d.distance > distSO;
        const exceedsO2 = hasSecondOrientation && distSO2 !== null && d.distance > distSO2;
        const exceedsAll = hasSecondOrientation ? exceedsO1 && exceedsO2 : exceedsO1;
        return { exceedsO1, exceedsO2, exceedsAll };
      });

      const bodyRows = rows.map((d) => {
        const distText = d.distance.toFixed(3);
        if (hasSecondOrientation) {
          return [
            t(d.pointNumber),
            formatDMS(radiansToDMS(d.hzRad)),
            formatDMS(radiansToDMS(d.hz2Rad)),
            d.hzOrient2Rad !== null ? formatDMS(radiansToDMS(d.hzOrient2Rad)) : '-',
            d.hzOrient2Face2Rad !== null ? formatDMS(radiansToDMS(d.hzOrient2Face2Rad)) : '-',
            distText,
          ];
        }
        return [
          t(d.pointNumber),
          formatDMS(radiansToDMS(d.hzRad)),
          formatDMS(radiansToDMS(d.hz2Rad)),
          distText,
        ];
      });

      const lastColIndex = headRow.length - 1;

      autoTable(doc, {
        startY: subtitleParts.length > 0 ? 28 : 24,
        head: [headRow],
        body: bodyRows,
        theme: 'grid',
        margin: { left: 12, right: 12, bottom: 16 },
        styles: {
          font: sansFont,
          fontSize: hasSecondOrientation ? 9 : 10,
          cellPadding: { top: 2.8, bottom: 2.8, left: 3, right: 3 },
          lineColor: [203, 213, 225],
          lineWidth: 0.2,
          textColor: [15, 23, 42],
          valign: 'middle',
        },
        headStyles: {
          font: sansFont,
          fontStyle: 'bold',
          fillColor: [241, 245, 249],
          textColor: [51, 65, 85],
          halign: 'center',
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles: hasSecondOrientation
          ? {
              0: { halign: 'left', font: sansFont, fontStyle: 'bold' },
              1: { halign: 'center', font: monoFont, fontStyle: 'normal' },
              2: { halign: 'center', font: monoFont, fontStyle: 'normal' },
              3: { halign: 'center', font: monoFont, fontStyle: 'normal' },
              4: { halign: 'center', font: monoFont, fontStyle: 'normal' },
              5: { halign: 'right', font: monoFont, fontStyle: 'normal' },
            }
          : {
              0: { halign: 'left', font: sansFont, fontStyle: 'bold' },
              1: { halign: 'center', font: monoFont, fontStyle: 'normal' },
              2: { halign: 'center', font: monoFont, fontStyle: 'normal' },
              3: { halign: 'right', font: monoFont, fontStyle: 'normal' },
            },
        didParseCell: (data) => {
          if (data.section === 'head') {
            if (data.column.index === 0) data.cell.styles.halign = 'left';
            else if (data.column.index === lastColIndex) data.cell.styles.halign = 'right';
            else data.cell.styles.halign = 'center';
            return;
          }
          if (data.section !== 'body') return;

          const flags = rowFlags[data.row.index];
          if (!flags) return;

          const isRed =
            (data.column.index === 0 && flags.exceedsAll) ||
            (data.column.index === lastColIndex && flags.exceedsAll) ||
            ((data.column.index === 1 || data.column.index === 2) && flags.exceedsO1) ||
            (hasSecondOrientation && (data.column.index === 3 || data.column.index === 4) && flags.exceedsO2);

          if (isRed) {
            data.cell.styles.fillColor = [254, 242, 242];
            data.cell.styles.textColor = [153, 27, 27];
          }
        },
        didDrawPage: (data) => {
          const totalPages = doc.getNumberOfPages();
          const pageHeight = doc.internal.pageSize.getHeight();
          doc.setFont(sansFont, 'normal');
          doc.setFontSize(8);
          doc.setTextColor(148, 163, 184);
          doc.text(t('E iskolčenje'), data.settings.margin.left, pageHeight - 8);
          doc.text(
            `${data.pageNumber} / ${totalPages}`,
            pageWidth - data.settings.margin.right,
            pageHeight - 8,
            { align: 'right' }
          );
        },
      });

      const pdfBlob = doc.output('blob');
      await saveBlobWithFilePicker({
        defaultName,
        mimeType: 'application/pdf',
        blob: pdfBlob,
      });
    } catch (error) {
      console.error('Greška prilikom izvoza PDF:', error);
      alert('Došlo je do greške prilikom čuvanja PDF fajla.');
    }
  };

  const exportDXF = async () => {
    if (points.length === 0) return;

    const defaultName = `skica_iskolcenja_${station.stationNumber || 'izvoz'}.dxf`;
    const dxfContent = buildDxf(points, station);
    const blob = new Blob([dxfContent], { type: 'application/dxf;charset=us-ascii' });

    try {
      await saveBlobWithFilePicker({
        defaultName,
        mimeType: 'application/dxf',
        blob,
      });
    } catch (error) {
      console.error('Greška prilikom izvoza DXF:', error);
      alert('Došlo je do greške prilikom čuvanja DXF fajla.');
    }
  };

  const exportDetailPointsCSV = async () => {
    if (points.length === 0) return;

    const lines: string[] = [
      ['Broj tačke', 'Y', 'X'].map(csvCell).join(';'),
    ];
    points.forEach((p) => {
      lines.push(
        [p.pointNumber, p.y.toFixed(3), p.x.toFixed(3)].map(csvCell).join(';')
      );
    });

    const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
    const defaultName = `detaljne_tacke_${station.stationNumber || 'izvoz'}.csv`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });

    try {
      await saveBlobWithFilePicker({
        defaultName,
        mimeType: 'text/csv',
        blob,
      });
    } catch (error) {
      console.error('Greška prilikom izvoza detaljnih tačaka:', error);
      alert('Došlo je do greške prilikom čuvanja CSV fajla.');
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
        <h2 className="text-2xl font-bold text-slate-800 mb-2 flex items-center gap-2">
          <Download className="text-indigo-600 w-6 h-6" /> Izvoz podataka
        </h2>
        <p className="text-slate-500 mb-2">Sačuvajte proračune za dalju obradu u CAD alatima ili štampu.</p>
        <p className="text-slate-500 text-sm mb-8">
          Pritiskom na izvoz otvara se dijalog za izbor <b>mjesta</b> i <b>naziva fajla</b> (na Android/iOS sistemski „Sačuvaj kao“). U pregledaču: ako je podržano, koristi se dijalog čuvanja; inače unos naziva i preuzimanje fajla.
        </p>

        <div className="max-w-md">
          <button 
            onClick={exportCSV}
            disabled={!dirUgaoSO}
            className="w-full flex items-center gap-4 p-6 bg-white border border-slate-200 rounded-2xl hover:border-indigo-500 hover:shadow-xl hover:shadow-indigo-500/5 transition-all group disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="w-14 h-14 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <FileText className="w-7 h-7" />
            </div>
            <div className="text-left">
              <h3 className="font-bold text-slate-800">CSV Tabela</h3>
              <p className="text-sm text-slate-500">Izvezi elemente iskolčenja u .csv formatu</p>
            </div>
          </button>
          <button 
            onClick={exportPDF}
            disabled={!dirUgaoSO}
            className="w-full flex items-center gap-4 p-6 bg-white border border-slate-200 rounded-2xl hover:border-indigo-500 hover:shadow-xl hover:shadow-indigo-500/5 transition-all group disabled:opacity-50 disabled:cursor-not-allowed mt-4"
          >
            <div className="w-14 h-14 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <FileDown className="w-7 h-7" />
            </div>
            <div className="text-left">
              <h3 className="font-bold text-slate-800">PDF Tabela</h3>
              <p className="text-sm text-slate-500">Izvezi elemente iskolčenja u .pdf formatu</p>
            </div>
          </button>
          <button
            onClick={exportDXF}
            disabled={points.length === 0}
            className="w-full flex items-center gap-4 p-6 bg-white border border-slate-200 rounded-2xl hover:border-indigo-500 hover:shadow-xl hover:shadow-indigo-500/5 transition-all group disabled:opacity-50 disabled:cursor-not-allowed mt-4"
          >
            <div className="w-14 h-14 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <FileDown className="w-7 h-7" />
            </div>
            <div className="text-left">
              <h3 className="font-bold text-slate-800">DXF Skica</h3>
              <p className="text-sm text-slate-500">Izvezi tacke, linije i brojeve tacaka u .dxf formatu</p>
            </div>
          </button>
          <button
            onClick={exportDetailPointsCSV}
            disabled={points.length === 0}
            className="w-full flex items-center gap-4 p-6 bg-white border border-slate-200 rounded-2xl hover:border-indigo-500 hover:shadow-xl hover:shadow-indigo-500/5 transition-all group disabled:opacity-50 disabled:cursor-not-allowed mt-4"
          >
            <div className="w-14 h-14 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <FileText className="w-7 h-7" />
            </div>
            <div className="text-left">
              <h3 className="font-bold text-slate-800">Detaljne tačke</h3>
              <p className="text-sm text-slate-500">Izvezi Broj tačke, Y, X u .csv formatu ({points.length})</p>
            </div>
          </button>
        </div>
        
        {!dirUgaoSO && (
          <div className="mt-8 p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-700 text-sm font-medium">
            Izvoz će postati dostupan nakon što izvršite proračun stanice i orijentacije.
          </div>
        )}
      </div>
    </div>
  );
};

export default ExportTab;
