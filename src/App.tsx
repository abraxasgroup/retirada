import { motion, useScroll, useTransform } from 'motion/react';
import { Home, Users, ArrowDown, Sparkles, Music, VolumeX } from 'lucide-react';
import { useRef, useState, useCallback, useEffect } from 'react';

// ── Stable star data ──
const STARS = Array.from({ length: 100 }, (_, i) => ({
  id:       i,
  top:      ((i * 17.3 + 5.1) % 100).toFixed(2),
  left:     ((i * 31.7 + 12.9) % 100).toFixed(2),
  size:     i % 5 === 0 ? 2.5 : i % 3 === 0 ? 1.5 : 1,
  duration: 2 + (i % 6),
  delay:    (i % 4) * 0.7,
  opacity:  0.08 + (i % 5) * 0.08,
}));

// ── Piano engine ──
// D minor pentatonic: D3 D4 F3 F4 A3 A4 C4 C5 G3 G4 — sparse, cinematic
const PIANO_NOTES = [
  146.83, // D3
  196.00, // G3
  220.00, // A3
  261.63, // C4
  293.66, // D4
  349.23, // F4
  392.00, // G4
  440.00, // A4
  523.25, // C5
  587.33, // D5
];

// Weighted sequence — lower notes favored for gravity
const NOTE_SEQ = [0, 2, 4, 1, 3, 5, 4, 6, 2, 7, 3, 5, 8, 1, 4, 9, 2, 6];

function createReverb(ctx: AudioContext): ConvolverNode {
  const convolver = ctx.createConvolver();
  const rate = ctx.sampleRate;
  const length = rate * 3.5; // 3.5s reverb tail
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.5);
    }
  }
  convolver.buffer = impulse;
  return convolver;
}

function playNote(
  ctx: AudioContext,
  reverb: ConvolverNode,
  masterGain: GainNode,
  freq: number,
  when: number,
) {
  const env = ctx.createGain();
  const dryGain  = ctx.createGain();
  const wetGain  = ctx.createGain();
  dryGain.gain.value = 0.35;
  wetGain.gain.value = 0.65;

  // Harmonics: fundamental + octave + fifth for piano timbre
  const harmonics: Array<[number, number, OscillatorType]> = [
    [freq,       0.55, 'triangle'],
    [freq * 2,   0.18, 'triangle'],
    [freq * 3,   0.08, 'sine'],
    [freq * 0.5, 0.12, 'sine'],
  ];

  harmonics.forEach(([f, amp, type]) => {
    const osc = ctx.createOscillator();
    const g   = ctx.createGain();
    osc.type = type;
    osc.frequency.value = f;
    g.gain.value = amp;
    osc.connect(g);
    g.connect(env);
    osc.start(when);
    osc.stop(when + 6);
  });

  // ADSR envelope — slow attack, long release like a sustain pedal
  const vel = 0.12 + Math.random() * 0.06;
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(vel, when + 0.025);
  env.gain.exponentialRampToValueAtTime(vel * 0.55, when + 0.4);
  env.gain.exponentialRampToValueAtTime(0.001, when + 5.5);

  env.connect(dryGain);
  env.connect(reverb);
  dryGain.connect(masterGain);
  reverb.connect(wetGain);
  wetGain.connect(masterGain);
}

function usePiano() {
  const [playing, setPlaying] = useState(false);
  const ctxRef      = useRef<AudioContext | null>(null);
  const masterRef   = useRef<GainNode | null>(null);
  const reverbRef   = useRef<ConvolverNode | null>(null);
  const timerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteIdxRef  = useRef(0);

  const scheduleNext = useCallback(() => {
    const ctx    = ctxRef.current!;
    const reverb = reverbRef.current!;
    const master = masterRef.current!;

    const idx   = NOTE_SEQ[noteIdxRef.current % NOTE_SEQ.length];
    const freq  = PIANO_NOTES[idx];
    noteIdxRef.current++;

    playNote(ctx, reverb, master, freq, ctx.currentTime);

    // Occasionally play a soft chord (two notes close together)
    if (noteIdxRef.current % 5 === 0) {
      const idx2 = NOTE_SEQ[(noteIdxRef.current + 3) % NOTE_SEQ.length];
      setTimeout(() => {
        if (ctxRef.current && masterRef.current && reverbRef.current) {
          playNote(ctx, reverb, master, PIANO_NOTES[idx2], ctx.currentTime);
        }
      }, 180);
    }

    // Next note: 2.2s – 5.8s gap (sparse, cinematic)
    const gap = 2200 + Math.random() * 3600;
    timerRef.current = setTimeout(scheduleNext, gap);
  }, []);

  const start = useCallback(() => {
    if (playing) return;
    const ctx    = new AudioContext();
    const master = ctx.createGain();
    const reverb = createReverb(ctx);
    master.gain.value = 0;
    master.connect(ctx.destination);

    ctxRef.current    = ctx;
    masterRef.current = master;
    reverbRef.current = reverb;

    // Fade in
    master.gain.linearRampToValueAtTime(0.7, ctx.currentTime + 2.5);

    setPlaying(true);
    scheduleNext();
  }, [playing, scheduleNext]);

  const stop = useCallback(() => {
    if (!playing) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    const master = masterRef.current;
    const ctx    = ctxRef.current;
    if (master && ctx) {
      master.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.5);
      setTimeout(() => ctx.close(), 1600);
    }
    ctxRef.current    = null;
    masterRef.current = null;
    reverbRef.current = null;
    setPlaying(false);
  }, [playing]);

  // Cleanup on unmount
  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    ctxRef.current?.close();
  }, []);

  return { playing, start, stop, toggle: playing ? stop : start };
}

// ─────────────────────────────────────────────
export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });
  const { playing, toggle } = usePiano();

  // ── Space scene ──
  const spaceOpacity = useTransform(scrollYProgress, [0.28, 0.44], [1, 0]);
  const videoScale   = useTransform(scrollYProgress, [0, 0.4], [1, 2.2]);
  const videoRotate  = useTransform(scrollYProgress, [0, 0.4], [0, 18]);
  const videoBlur    = useTransform(scrollYProgress, [0.22, 0.42], [0, 16]);
  const ringScale    = useTransform(scrollYProgress, [0, 0.4], [1, 3]);
  const nebulaY      = useTransform(scrollYProgress, [0, 0.4], [0, -60]);

  // ── Text ──
  const spaceTextOpacity = useTransform(scrollYProgress, [0, 0.18], [1, 0]);
  const spaceTagOpacity  = useTransform(scrollYProgress, [0, 0.12], [1, 0]);

  // ── Home scene ──
  const homeOpacity = useTransform(scrollYProgress, [0.42, 0.58], [0, 1]);
  const homeScale   = useTransform(scrollYProgress, [0.42, 0.62], [0.88, 1]);
  const homeY       = useTransform(scrollYProgress, [0.42, 0.62], [80, 0]);
  const homeTextOp  = useTransform(scrollYProgress, [0.55, 0.72], [0, 1]);

  // ── Flash ──
  const flashOp = useTransform(scrollYProgress, [0.39, 0.43, 0.47], [0, 1, 0]);

  return (
    <div ref={containerRef} className="h-[500vh] bg-space-deep relative font-sans noise">

      {/* ══════════════════════════════════════
          FIXED CANVAS
      ══════════════════════════════════════ */}
      <div className="fixed inset-0 overflow-hidden">

        {/* ─── LAYER 1: SPACE ─── */}
        <motion.div
          style={{ opacity: spaceOpacity }}
          className="absolute inset-0 flex items-center justify-center"
        >
          {/* Nebula blobs */}
          <motion.div style={{ y: nebulaY }} className="absolute inset-0 pointer-events-none">
            <div className="absolute top-[-15%] left-[-5%]  w-[55%] h-[55%] rounded-full bg-indigo-800/20 blur-[120px]" />
            <div className="absolute bottom-[-20%] right-[-5%] w-[60%] h-[60%] rounded-full bg-cyan-900/20  blur-[140px]" />
            <div className="absolute top-[30%] left-[35%]  w-[30%] h-[30%] rounded-full bg-violet-900/15 blur-[80px]" />
          </motion.div>

          {/* Star field */}
          <div className="absolute inset-0 pointer-events-none">
            {STARS.map(s => (
              <span
                key={s.id}
                className="absolute rounded-full bg-white"
                style={{
                  top:      `${s.top}%`,
                  left:     `${s.left}%`,
                  width:    `${s.size}px`,
                  height:   `${s.size}px`,
                  opacity:  s.opacity,
                  animation: `twinkle ${s.duration}s ${s.delay}s ease-in-out infinite`,
                }}
              />
            ))}
          </div>

          {/* Video + orbital rings */}
          <motion.div
            style={{
              scale:  videoScale,
              rotate: videoRotate,
              filter: useTransform(videoBlur, v => `blur(${v}px)`),
            }}
            className="relative z-10 flex items-center justify-center"
          >
            <motion.div
              style={{ scale: ringScale }}
              className="absolute w-[420px] h-[420px] rounded-full border border-cyan-500/10 pointer-events-none"
            />
            <div className="absolute w-[440px] h-[440px] rounded-full border border-indigo-400/8  pointer-events-none orbit-slow" />
            <div className="absolute w-[380px] h-[380px] rounded-full border border-cyan-400/12  pointer-events-none orbit-fast" />
            <div className="absolute w-[340px] h-[340px] rounded-full bg-cyan-500/8 blur-[40px] pointer-events-none" />

            <div className="relative w-[300px] h-[300px] md:w-[360px] md:h-[360px] rounded-full overflow-hidden ring-1 ring-cyan-400/30 shadow-[0_0_60px_rgba(34,211,238,0.15),0_0_120px_rgba(99,102,241,0.10)]">
              <video autoPlay loop muted playsInline
                className="absolute inset-0 w-full h-full object-cover"
                src="/oficina3d.mp4"
              />
              <div className="absolute inset-0 scan-lines pointer-events-none" />
              <div className="absolute inset-0 rounded-full shadow-[inset_0_0_40px_rgba(5,5,8,0.6)] pointer-events-none" />
            </div>

            <div className="absolute w-[340px] h-[340px] rounded-full orbit-dot pointer-events-none">
              <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_2px_rgba(34,211,238,0.8)]" />
            </div>
          </motion.div>

          {/* Space text */}
          <motion.div
            style={{ opacity: spaceTextOpacity }}
            className="absolute bottom-[14%] left-1/2 -translate-x-1/2 text-center pointer-events-none"
          >
            <motion.p
              style={{ opacity: spaceTagOpacity }}
              className="font-mono text-[9px] uppercase tracking-[0.35em] text-cyan-400/50 mb-3"
            >
              System.Status: Active_Overload
            </motion.p>
            <h2 className="text-3xl md:text-5xl font-serif italic text-white/90 tracking-tight whitespace-nowrap">
              El Ruido del Espacio
            </h2>
          </motion.div>
        </motion.div>

        {/* ─── FLASH ─── */}
        <motion.div
          style={{ opacity: flashOp }}
          className="absolute inset-0 bg-white z-40 pointer-events-none"
        />

        {/* ─── LAYER 2: HOME ─── */}
        <motion.div
          style={{ opacity: homeOpacity, scale: homeScale, y: homeY }}
          className="absolute inset-0 bg-warm-sun flex flex-col items-center justify-center text-slate-900 px-6 z-30"
        >
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-[-15%] right-[-10%] w-[60%] h-[60%] rounded-full bg-accent-amber/8  blur-[130px]" />
            <div className="absolute bottom-[-20%] left-[-10%] w-[70%] h-[70%] rounded-full bg-green-200/12 blur-[150px]" />
            <div className="absolute top-[40%] left-[30%]  w-[40%] h-[40%] rounded-full bg-rose-100/15   blur-[90px]"  />
          </div>

          <motion.div style={{ opacity: homeTextOp }} className="z-10 text-center max-w-2xl">
            <div className="flex justify-center gap-5 mb-10">
              <Users size={28} className="text-accent-amber/50" />
              <Home  size={28} className="text-accent-amber/50" />
            </div>

            <h1 className="text-6xl md:text-[7.5rem] font-serif tracking-tighter leading-[0.85] mb-6 text-slate-900">
              El Arte de <br />
              <span className="italic text-slate-700">Detenerse.</span>
            </h1>

            <p className="text-base md:text-lg font-sans font-light leading-relaxed text-slate-500 mb-10 max-w-md mx-auto">
              Del vacío tecnológico a la plenitud del buen pasar.<br />
              Redescubre lo que realmente importa cuando el ruido se apaga.
            </p>

            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <motion.button
                whileHover={{ scale: 1.04, boxShadow: '0 20px 60px rgba(15,15,30,0.18)' }}
                whileTap={{ scale: 0.97 }}
                className="px-8 py-4 bg-slate-900 text-white rounded-full font-serif italic text-lg shadow-xl shadow-slate-900/15"
              >
                Conoce tu refugio
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.97 }}
                className="px-8 py-4 border border-slate-300 text-slate-600 rounded-full font-sans text-sm tracking-wide hover:border-slate-400 transition-colors"
              >
                ¿Qué es Retirada?
              </motion.button>
            </div>

            <div className="mt-14 flex flex-col sm:flex-row gap-6 justify-center items-center opacity-50">
              {['12 años de experiencia', 'Más de 800 familias', 'Retiro personalizado'].map(t => (
                <span key={t} className="font-mono text-[10px] uppercase tracking-widest text-slate-400">{t}</span>
              ))}
            </div>
          </motion.div>
        </motion.div>
      </div>

      {/* ─── Scroll indicator ─── */}
      <motion.div
        style={{ opacity: spaceTextOpacity }}
        className="fixed bottom-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 text-indigo-400/35 z-50 pointer-events-none"
      >
        <p className="font-mono text-[9px] uppercase tracking-widest">Desplaza para retirarte</p>
        <ArrowDown size={14} className="animate-bounce" />
      </motion.div>

      {/* ─── Home badge ─── */}
      <motion.div
        style={{ opacity: homeTextOp }}
        className="fixed top-10 right-10 z-50 pointer-events-none flex items-center gap-2"
      >
        <Sparkles size={16} className="text-accent-amber/60" />
        <span className="font-mono text-[9px] uppercase tracking-widest text-slate-400/70">Paz Interior</span>
      </motion.div>

      {/* ─── Music toggle ─── */}
      <motion.button
        onClick={toggle}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.9 }}
        title={playing ? 'Silenciar piano' : 'Activar piano ambiental'}
        className="fixed bottom-10 right-10 z-50 w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors"
        style={{
          background: playing ? 'rgba(34,211,238,0.12)' : 'rgba(255,255,255,0.06)',
          border: playing ? '1px solid rgba(34,211,238,0.3)' : '1px solid rgba(255,255,255,0.1)',
        }}
      >
        {playing
          ? <Music  size={15} className="text-cyan-400" />
          : <VolumeX size={15} className="text-white/30" />
        }
      </motion.button>

    </div>
  );
}
