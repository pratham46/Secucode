namespace Secucode.Api.Data.Entities;

// Masters share a shape so one set of endpoints can serve them all.
public abstract class MasterEntity
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
}

public class Branch : MasterEntity { }      // a department, e.g. Computer Engineering

public class SchoolClass : MasterEntity { } // a year, e.g. TE

public class Batch : MasterEntity { }       // a group within a year, e.g. A1

public class Subject : MasterEntity { }     // e.g. Data Structures (CS301)

public class Room : MasterEntity            // a lab or hall, e.g. Lab 3
{
    public int? Capacity { get; set; }
}
