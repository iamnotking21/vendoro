
const FormSidebar = ({ title, tag }) => {
    return (
        <div className="loginSidebar bg-brand-600 px-9 py-12 hidden sm:flex flex-col gap-4 w-2/5 rounded-l-xl">
            <h1 className="font-display font-semibold text-white text-3xl leading-tight">{title}</h1>
            <p className="text-brand-100 text-lg pr-2 leading-relaxed">{tag}</p>
        </div>
    )
}

export default FormSidebar
