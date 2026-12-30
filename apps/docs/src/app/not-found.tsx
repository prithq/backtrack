import { Header, Footer } from "@/components/chrome";
import { Search } from "@/components/search";
export default function Missing() {
  return (
    <>
      <Header />
      <main id="main" className="wrap py-24">
        <h1 className="text-5xl">Page not found</h1>
        <p className="my-6">
          Search for another guide or{" "}
          <a className="underline" href="/">
            browse all documentation
          </a>
          .
        </p>
        <Search hero />
      </main>
      <Footer />
    </>
  );
}
