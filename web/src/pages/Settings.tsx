import { Download, Languages, LogOut, MonitorSmartphone, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowButton } from '../components/buttons/ArrowButton'
import { DepthButton } from '../components/buttons/DepthButton'
import { HoldButton } from '../components/buttons/HoldButton'
import { Field } from '../components/Field'
import { useToast } from '../components/Toast'
import { ApiError } from '../lib/api'
import { useDeleteMe, useLogout, useMe, useUpdateMe } from '../lib/auth'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { useT, words } from '../lib/i18n'

const W = words({
  en: { noName: 'Please tell us your name.', nameSaved: 'Name saved', pwFirst: 'Enter your password first.', back: 'Back to studio', title: 'Account & Privacy',
    signedInAs: 'Signed in as <b>{email}</b>', language: 'Language', languageLead: 'FitVerse for shoppers in English, Tamil, Hindi, Telugu, Kannada or Malayalam. Saved to your account, so your phone and computer match.',
    yourName: 'Your name', name: 'Name', saveName: 'Save name', sessions: 'Sessions',
    sessionsLead: 'Signing out everywhere ends every session on every phone and computer, including this one.', signOut: 'Sign out', signOutAll: 'Sign out everywhere',
    delete: 'Delete my account', deleteLead: "This removes your account and every measurement, photo setting and order linked to it. It can't be undone.",
    yourPw: 'Your password', hold: 'Hold to delete everything',
    exportTitle: 'Your data', exportLead: "Download everything FitVerse keeps about you in one file: your account, measurements, saved looks, wardrobe, orders and what you let shops see. Photos from your scans and try-ons are never stored, so they aren't in it.", exportBtn: 'Download my data' },
  ta: { noName: 'உங்கள் பெயரைச் சொல்லுங்கள்.', nameSaved: 'பெயர் சேமிக்கப்பட்டது', pwFirst: 'முதலில் உங்கள் கடவுச்சொல்லை உள்ளிடவும்.', back: 'ஸ்டுடியோவுக்குத் திரும்பு', title: 'கணக்கு & தனியுரிமை',
    signedInAs: '<b>{email}</b> ஆக உள்நுழைந்துள்ளீர்கள்', language: 'மொழி', languageLead: 'வாங்குபவர்களுக்கான FitVerse — ஆங்கிலம், தமிழ், இந்தி, தெலுங்கு, கன்னடம் அல்லது மலையாளத்தில். உங்கள் கணக்கில் சேமிக்கப்படும், அதனால் போனும் கணினியும் ஒரே மொழியில் இருக்கும்.',
    yourName: 'உங்கள் பெயர்', name: 'பெயர்', saveName: 'பெயரைச் சேமி', sessions: 'அமர்வுகள்',
    sessionsLead: 'எல்லா இடத்திலும் வெளியேறினால், இது உட்பட ஒவ்வொரு போனிலும் கணினியிலும் உள்ள அமர்வுகள் முடியும்.', signOut: 'வெளியேறு', signOutAll: 'எல்லா இடத்திலும் வெளியேறு',
    delete: 'என் கணக்கை நீக்கு', deleteLead: 'இது உங்கள் கணக்கையும், அதனுடன் இணைந்த எல்லா அளவுகள், பட அமைப்புகள், ஆர்டர்களையும் நீக்கும். திரும்பப் பெற முடியாது.',
    yourPw: 'உங்கள் கடவுச்சொல்', hold: 'அனைத்தையும் நீக்க அழுத்திப் பிடி',
    exportTitle: 'உங்கள் தரவு', exportLead: 'FitVerse உங்களைப் பற்றி வைத்திருக்கும் அனைத்தையும் ஒரே கோப்பாகப் பதிவிறக்குங்கள்: கணக்கு, அளவுகள், சேமித்த தோற்றங்கள், அலமாரி, ஆர்டர்கள், கடைகள் பார்க்க நீங்கள் அனுமதித்தவை. ஸ்கேன், ட்ரை-ஆன் படங்கள் ஒருபோதும் சேமிக்கப்படுவதில்லை, அதனால் அவை இதில் இல்லை.', exportBtn: 'என் தரவைப் பதிவிறக்கு' },
  hi: { noName: 'कृपया अपना नाम बताएँ।', nameSaved: 'नाम सेव हो गया', pwFirst: 'पहले अपना पासवर्ड लिखें।', back: 'स्टूडियो पर वापस', title: 'खाता और निजता',
    signedInAs: '<b>{email}</b> से साइन इन हैं', language: 'भाषा', languageLead: 'खरीदारों के लिए FitVerse अंग्रेज़ी, तमिल, हिंदी, तेलुगु, कन्नड़ या मलयालम में। आपके खाते में सेव होता है, ताकि फ़ोन और कंप्यूटर एक जैसे रहें।',
    yourName: 'आपका नाम', name: 'नाम', saveName: 'नाम सेव करें', sessions: 'सेशन',
    sessionsLead: 'हर जगह से साइन आउट करने पर इस डिवाइस समेत हर फ़ोन और कंप्यूटर के सेशन खत्म हो जाते हैं।', signOut: 'साइन आउट', signOutAll: 'हर जगह से साइन आउट',
    delete: 'मेरा खाता मिटाएँ', deleteLead: 'इससे आपका खाता और उससे जुड़े सभी नाप, फ़ोटो सेटिंग और ऑर्डर मिट जाएँगे। इसे वापस नहीं लाया जा सकता।',
    yourPw: 'आपका पासवर्ड', hold: 'सब कुछ मिटाने के लिए दबाकर रखें',
    exportTitle: 'आपका डेटा', exportLead: 'FitVerse आपके बारे में जो कुछ रखता है, सब एक फ़ाइल में डाउनलोड करें: खाता, नाप, सेव किए लुक, वॉर्डरोब, ऑर्डर और दुकानों को आपने क्या देखने दिया। स्कैन और ट्राई-ऑन की फ़ोटो कभी सेव नहीं होतीं, इसलिए वे इसमें नहीं हैं।', exportBtn: 'मेरा डेटा डाउनलोड करें' },
  te: { noName: 'దయచేసి మీ పేరు చెప్పండి.', nameSaved: 'పేరు సేవ్ అయింది', pwFirst: 'ముందు మీ పాస్‌వర్డ్ ఇవ్వండి.', back: 'స్టూడియోకి తిరిగి', title: 'ఖాతా & గోప్యత',
    signedInAs: '<b>{email}</b>గా సైన్ ఇన్ అయ్యారు', language: 'భాష', languageLead: 'కొనుగోలుదారుల కోసం FitVerse ఇంగ్లీష్, తమిళం, హిందీ, తెలుగు, కన్నడ లేదా మలయాళంలో. మీ ఖాతాలో సేవ్ అవుతుంది, కాబట్టి ఫోన్, కంప్యూటర్ రెండూ ఒకే భాషలో ఉంటాయి.',
    yourName: 'మీ పేరు', name: 'పేరు', saveName: 'పేరు సేవ్ చేయండి', sessions: 'సెషన్లు',
    sessionsLead: 'అన్నిచోట్లా సైన్ అవుట్ చేస్తే, ఇది సహా ప్రతి ఫోన్, కంప్యూటర్‌లో ప్రతి సెషన్ ముగుస్తుంది.', signOut: 'సైన్ అవుట్', signOutAll: 'అన్నిచోట్లా సైన్ అవుట్',
    delete: 'నా ఖాతా తొలగించండి', deleteLead: 'ఇది మీ ఖాతాను, దానికి లింక్ అయిన ప్రతి కొలత, ఫోటో సెట్టింగ్, ఆర్డర్‌ను తొలగిస్తుంది. దీన్ని తిరిగి పొందలేరు.',
    yourPw: 'మీ పాస్‌వర్డ్', hold: 'అన్నీ తొలగించడానికి నొక్కి పట్టుకోండి',
    exportTitle: 'మీ డేటా', exportLead: 'FitVerse మీ గురించి ఉంచే ప్రతిదాన్నీ ఒకే ఫైల్\u200cగా డౌన్\u200cలోడ్ చేయండి: ఖాతా, కొలతలు, సేవ్ చేసిన లుక్స్, వార్డ్\u200cరోబ్, ఆర్డర్లు, షాపులు చూడటానికి మీరు అనుమతించినవి. స్కాన్, ట్రై-ఆన్ ఫోటోలు ఎప్పుడూ సేవ్ కావు, కాబట్టి అవి ఇందులో ఉండవు.', exportBtn: 'నా డేటా డౌన్\u200cలోడ్ చేయండి' },
  kn: { noName: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರು ತಿಳಿಸಿ.', nameSaved: 'ಹೆಸರು ಉಳಿಸಲಾಗಿದೆ', pwFirst: 'ಮೊದಲು ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ.', back: 'ಸ್ಟುಡಿಯೋಗೆ ಹಿಂತಿರುಗಿ', title: 'ಖಾತೆ & ಗೌಪ್ಯತೆ',
    signedInAs: '<b>{email}</b> ಆಗಿ ಸೈನ್ ಇನ್ ಆಗಿದ್ದೀರಿ', language: 'ಭಾಷೆ', languageLead: 'ಗ್ರಾಹಕರಿಗಾಗಿ FitVerse ಇಂಗ್ಲಿಷ್, ತಮಿಳು, ಹಿಂದಿ, ತೆಲುಗು, ಕನ್ನಡ ಅಥವಾ ಮಲಯಾಳಂನಲ್ಲಿ. ನಿಮ್ಮ ಖಾತೆಯಲ್ಲಿ ಉಳಿಯುತ್ತದೆ, ಹಾಗಾಗಿ ಫೋನ್ ಮತ್ತು ಕಂಪ್ಯೂಟರ್ ಒಂದೇ ಭಾಷೆಯಲ್ಲಿರುತ್ತವೆ.',
    yourName: 'ನಿಮ್ಮ ಹೆಸರು', name: 'ಹೆಸರು', saveName: 'ಹೆಸರು ಉಳಿಸಿ', sessions: 'ಸೆಷನ್‌ಗಳು',
    sessionsLead: 'ಎಲ್ಲೆಡೆ ಸೈನ್ ಔಟ್ ಮಾಡಿದರೆ, ಇದನ್ನೂ ಸೇರಿ ಪ್ರತಿ ಫೋನ್ ಮತ್ತು ಕಂಪ್ಯೂಟರ್‌ನ ಪ್ರತಿ ಸೆಷನ್ ಕೊನೆಗೊಳ್ಳುತ್ತದೆ.', signOut: 'ಸೈನ್ ಔಟ್', signOutAll: 'ಎಲ್ಲೆಡೆ ಸೈನ್ ಔಟ್',
    delete: 'ನನ್ನ ಖಾತೆ ಅಳಿಸಿ', deleteLead: 'ಇದು ನಿಮ್ಮ ಖಾತೆಯನ್ನು ಮತ್ತು ಅದಕ್ಕೆ ಸಂಬಂಧಿಸಿದ ಪ್ರತಿ ಅಳತೆ, ಫೋಟೋ ಸೆಟ್ಟಿಂಗ್ ಮತ್ತು ಆರ್ಡರ್ ಅನ್ನು ಅಳಿಸುತ್ತದೆ. ಇದನ್ನು ಹಿಂಪಡೆಯಲಾಗದು.',
    yourPw: 'ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್', hold: 'ಎಲ್ಲವನ್ನೂ ಅಳಿಸಲು ಒತ್ತಿ ಹಿಡಿಯಿರಿ',
    exportTitle: 'ನಿಮ್ಮ ಡೇಟಾ', exportLead: 'FitVerse ನಿಮ್ಮ ಬಗ್ಗೆ ಇಟ್ಟುಕೊಂಡಿರುವ ಎಲ್ಲವನ್ನೂ ಒಂದೇ ಫೈಲ್ ಆಗಿ ಡೌನ್\u200cಲೋಡ್ ಮಾಡಿ: ಖಾತೆ, ಅಳತೆಗಳು, ಉಳಿಸಿದ ಲುಕ್\u200cಗಳು, ವಾರ್ಡ್\u200cರೋಬ್, ಆರ್ಡರ್\u200cಗಳು ಮತ್ತು ಅಂಗಡಿಗಳು ನೋಡಲು ನೀವು ಅನುಮತಿಸಿದವು. ಸ್ಕ್ಯಾನ್ ಮತ್ತು ಟ್ರೈ-ಆನ್ ಫೋಟೋಗಳನ್ನು ಎಂದೂ ಉಳಿಸುವುದಿಲ್ಲ, ಹಾಗಾಗಿ ಅವು ಇದರಲ್ಲಿಲ್ಲ.', exportBtn: 'ನನ್ನ ಡೇಟಾ ಡೌನ್\u200cಲೋಡ್ ಮಾಡಿ' },
  ml: { noName: 'ദയവായി നിങ്ങളുടെ പേര് പറയൂ.', nameSaved: 'പേര് സേവ് ചെയ്തു', pwFirst: 'ആദ്യം പാസ്‌വേഡ് നൽകുക.', back: 'സ്റ്റുഡിയോയിലേക്ക് മടങ്ങുക', title: 'അക്കൗണ്ട് & സ്വകാര്യത',
    signedInAs: '<b>{email}</b> ആയി സൈൻ ഇൻ ചെയ്തിരിക്കുന്നു', language: 'ഭാഷ', languageLead: 'ഷോപ്പർമാർക്കുള്ള FitVerse ഇംഗ്ലീഷ്, തമിഴ്, ഹിന്ദി, തെലുങ്ക്, കന്നഡ അല്ലെങ്കിൽ മലയാളത്തിൽ. അക്കൗണ്ടിൽ സേവ് ആകും, അതിനാൽ ഫോണും കമ്പ്യൂട്ടറും ഒരേ ഭാഷയിലായിരിക്കും.',
    yourName: 'നിങ്ങളുടെ പേര്', name: 'പേര്', saveName: 'പേര് സേവ് ചെയ്യുക', sessions: 'സെഷനുകൾ',
    sessionsLead: 'എല്ലായിടത്തും സൈൻ ഔട്ട് ചെയ്താൽ, ഇതുൾപ്പെടെ എല്ലാ ഫോണിലും കമ്പ്യൂട്ടറിലുമുള്ള എല്ലാ സെഷനും അവസാനിക്കും.', signOut: 'സൈൻ ഔട്ട്', signOutAll: 'എല്ലായിടത്തും സൈൻ ഔട്ട്',
    delete: 'എന്റെ അക്കൗണ്ട് നീക്കം ചെയ്യുക', deleteLead: 'ഇത് നിങ്ങളുടെ അക്കൗണ്ടും അതുമായി ബന്ധപ്പെട്ട എല്ലാ അളവുകളും ഫോട്ടോ ക്രമീകരണങ്ങളും ഓർഡറുകളും നീക്കം ചെയ്യും. ഇത് തിരിച്ചെടുക്കാനാവില്ല.',
    yourPw: 'നിങ്ങളുടെ പാസ്‌വേഡ്', hold: 'എല്ലാം നീക്കം ചെയ്യാൻ അമർത്തിപ്പിടിക്കുക',
    exportTitle: 'നിങ്ങളുടെ ഡാറ്റ', exportLead: 'FitVerse നിങ്ങളെക്കുറിച്ച് സൂക്ഷിക്കുന്നതെല്ലാം ഒറ്റ ഫയലായി ഡൗൺലോഡ് ചെയ്യൂ: അക്കൗണ്ട്, അളവുകൾ, സേവ് ചെയ്ത ലുക്കുകൾ, വാർഡ്രോബ്, ഓർഡറുകൾ, കടകൾക്ക് കാണാൻ നിങ്ങൾ അനുവദിച്ചവ. സ്കാനിലെയും ട്രൈ-ഓണിലെയും ഫോട്ടോകൾ ഒരിക്കലും സേവ് ചെയ്യില്ല, അതിനാൽ അവ ഇതിലില്ല.', exportBtn: 'എന്റെ ഡാറ്റ ഡൗൺലോഡ് ചെയ്യുക' },
})

function Card({ children, danger }: { children: React.ReactNode; danger?: boolean }) {
  return <div className={danger ? 'rounded-[28px] border-2 border-kumkum/30 bg-kumkum/5 p-7 md:p-9' : 'rounded-[28px] bg-ivory p-7 md:p-9'}>{children}</div>
}

export default function Settings() {
  const { data: me } = useMe()
  const nav = useNavigate()
  const toast = useToast()
  const update = useUpdateMe()
  const logout = useLogout(false, () => nav('/signin'))
  const logoutAll = useLogout(true, () => nav('/signin'))
  const del = useDeleteMe(() => nav('/?deleted=1', { replace: true }))

  const [name, setName] = useState(me?.name ?? '')
  const [nameErr, setNameErr] = useState('')
  const [password, setPassword] = useState('')
  const [pwErr, setPwErr] = useState('')
  const t = useT(W)

  async function saveName(e: React.FormEvent) {
    e.preventDefault()
    setNameErr('')
    if (!name.trim()) return setNameErr(t('noName'))
    try {
      await update.mutateAsync({ name })
      toast(t('nameSaved'))
    } catch (err) {
      if (err instanceof ApiError) setNameErr(err.fields.name ?? err.message)
    }
  }

  async function deleteAccount() {
    setPwErr('')
    if (!password) return setPwErr(t('pwFirst'))
    try {
      await del.mutateAsync({ password })
    } catch (err) {
      if (err instanceof ApiError) setPwErr(err.fields.password ?? err.message)
    }
  }

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap max-w-3xl">
        <Link to="/studio" className="inline-flex min-h-11 items-center text-sm font-bold text-muted hover:text-ink">← {t('back')}</Link>
        <h1 className="mt-2 text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">{t('title')}</h1>
        <p className="mt-3 text-lg text-muted">{t.rich('signedInAs', { b: (x) => <strong className="text-ink [overflow-wrap:anywhere]">{x}</strong> }, { email: me?.email ?? '' })}</p>

        <div className="mt-10 grid gap-6">
          <Card>
            <h2 className="flex items-center gap-3 text-2xl"><Languages className="size-6 text-peacock" aria-hidden /> {t('language')}</h2>
            <p className="mt-2 text-muted">{t('languageLead')}</p>
            <LanguageSwitch className="mt-5" />
          </Card>

          <Card>
            <h2 className="text-2xl">{t('yourName')}</h2>
            <form onSubmit={saveName} noValidate className="mt-5 grid gap-4 sm:grid-cols-[1fr_200px] sm:items-start">
              <Field label={t('name')} name="name" value={name} onChange={(e) => { setName(e.target.value); setNameErr('') }} error={nameErr} autoComplete="name" />
              <DepthButton type="submit" busy={update.isPending}>{t('saveName')}</DepthButton>
            </form>
          </Card>

          <Card>
            <h2 className="text-2xl">{t('sessions')}</h2>
            <p className="mt-2 text-muted">{t('sessionsLead')}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ArrowButton onClick={() => logout.mutate()}>
                <span className="inline-flex items-center gap-2"><LogOut className="size-4" aria-hidden /> {t('signOut')}</span>
              </ArrowButton>
              <ArrowButton onClick={() => logoutAll.mutate()}>
                <span className="inline-flex items-center gap-2"><MonitorSmartphone className="size-4" aria-hidden /> {t('signOutAll')}</span>
              </ArrowButton>
            </div>
          </Card>

          <Card>
            <h2 className="flex items-center gap-3 text-2xl"><Download className="size-6 text-peacock" aria-hidden /> {t('exportTitle')}</h2>
            <p className="mt-2 text-muted">{t('exportLead')}</p>
            <div className="mt-6">
              <ArrowButton href="/api/v1/me/export">
                <span className="inline-flex items-center gap-2"><Download className="size-4" aria-hidden /> {t('exportBtn')}</span>
              </ArrowButton>
            </div>
          </Card>

          <Card danger>
            <h2 className="flex items-center gap-3 text-2xl text-kumkum-deep"><Trash2 className="size-6" aria-hidden /> {t('delete')}</h2>
            <p className="mt-2 text-ink/75">{t('deleteLead')}</p>
            <div className="mt-6 grid gap-4">
              <Field label={t('yourPw')} name="delete-password" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setPwErr('') }} error={pwErr} />
              <HoldButton onConfirm={deleteAccount} busy={del.isPending}>{t('hold')}</HoldButton>
            </div>
          </Card>
        </div>
      </div>
    </section>
  )
}
